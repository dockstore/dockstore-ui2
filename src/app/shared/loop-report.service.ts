/*
 *    Copyright 2026 OICR and UCSC
 *
 *    Licensed under the Apache License, Version 2.0 (the "License");
 *    you may not use this file except in compliance with the License.
 *    You may obtain a copy of the License at
 *
 *        http://www.apache.org/licenses/LICENSE-2.0
 *
 *    Unless required by applicable law or agreed to in writing, software
 *    distributed under the License is distributed on an "AS IS" BASIS,
 *    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *    See the License for the specific language governing permissions and
 *    limitations under the License.
 */
import { HttpClient } from '@angular/common/http';
import { ErrorHandler, Injectable } from '@angular/core';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router } from '@angular/router';

/** A report is sent when the search page is created this many times... */
const THRESHOLD = 20;
/** ...within this many milliseconds. */
const WINDOW_MS = 5000;
const MAX_REPORTS = 2;
const MIN_MS_BETWEEN_REPORTS = 30000;
const MAX_EVENTS = 15;
/**
 * Field length limits, which keep the request line well under nginx's 8k limit, even if every character is percent-encoded:
 * 4 urls + 2 errors + events + about 200 of everything else = 2100 characters, at most 6300 encoded.
 */
const MAX_URL = 200;
const MAX_ERROR = 250;
const MAX_EVENTS_LENGTH = 600;
/** Any same-origin path works, because the web server logs the query string whatever the response is. */
const REPORT_PATH = '/robots.txt';

const initialUrl = window.location.pathname + window.location.search;
let uncaughtErrorCount = 0;
let lastUncaughtError = '';

function describeError(error: any): string {
  const frames = String(error?.stack ?? '')
    .split('\n')
    .slice(1, 4)
    .map((frame) => frame.trim().replace(window.location.origin, ''));
  return [String(error?.message ?? error), ...frames].join('|').slice(0, MAX_ERROR);
}

function describeFunction(fn: unknown): string {
  const source = Function.prototype.toString.call(fn);
  return source.includes('[native code]') ? 'native' : source.replace(/\s+/g, ' ').slice(0, 80);
}

/**
 * Remembers the most recent uncaught error, so that a loop report can include it.
 */
@Injectable()
export class RecordingErrorHandler extends ErrorHandler {
  handleError(error: any): void {
    uncaughtErrorCount++;
    lastUncaughtError = describeError(error);
    super.handleError(error);
  }
}

/**
 * Detects the runaway navigation loop that recreates the search page many times per second, and reports the
 * state of the browser and router by making a single request, with the information in the query string, so
 * that it appears in the web server's access log.  Nothing is sent unless a loop is detected.
 */
@Injectable({ providedIn: 'root' })
export class LoopReportService {
  private events: string[] = [];
  private lastEventUrl = '';
  private lastNavigationId = 0;
  private lastNavigationError = '';
  private creationCount = 0;
  private creationTimes: number[] = [];
  private reportCount = 0;
  private lastReportTime = 0;

  constructor(private router: Router, private http: HttpClient) {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.lastNavigationId = event.id;
        this.addEvent('S', event);
      } else if (event instanceof NavigationEnd) {
        this.addEvent('E', event);
      } else if (event instanceof NavigationSkipped) {
        this.addEvent('K' + (event.code ?? ''), event);
      } else if (event instanceof NavigationCancel) {
        this.lastNavigationError = `cancel${event.code ?? ''}|${event.reason}`.slice(0, MAX_ERROR);
        this.addEvent('C' + (event.code ?? ''), event);
      } else if (event instanceof NavigationError) {
        this.lastNavigationError = describeError(event.error);
        this.addEvent('X', event);
      }
    });
  }

  /**
   * Call this at the very start of the search page's constructor.
   */
  searchPageCreated(): void {
    try {
      const now = Math.round(performance.now());
      this.creationCount++;
      this.creationTimes.push(now);
      if (this.creationTimes.length > THRESHOLD) {
        this.creationTimes.shift();
      }
      const isLooping = this.creationTimes.length === THRESHOLD && now - this.creationTimes[0] <= WINDOW_MS;
      const mayReport = this.reportCount < MAX_REPORTS && (this.reportCount === 0 || now - this.lastReportTime >= MIN_MS_BETWEEN_REPORTS);
      if (isLooping && mayReport) {
        this.reportCount++;
        this.lastReportTime = now;
        this.http.get(REPORT_PATH, { params: this.createReport(now), responseType: 'text' }).subscribe({ error: () => {} });
      }
    } catch {
      // The instrumentation must never break the search page.
    }
  }

  private addEvent(type: string, event: { id: number; url: string }): void {
    // To save space, include the url only if it differs from the previous event's url.
    const url = event.url === this.lastEventUrl ? '' : ':' + event.url.slice(0, MAX_URL);
    this.lastEventUrl = event.url;
    this.events.push(`${type}${event.id}:${Math.round(performance.now())}${url}`);
    if (this.events.length > MAX_EVENTS) {
      this.events.shift();
    }
  }

  private createReport(now: number): { [name: string]: string } {
    const location = window.location;
    const history = window.history;
    const report = {
      loopReport: String(this.reportCount),
      // Number of times the search page was created, and milliseconds since the page was loaded.
      n: String(this.creationCount),
      ms: String(now),
      // The url the page was loaded at, the browser's current url, and the router's current url.
      first: initialUrl.slice(0, MAX_URL),
      loc: (location.pathname + location.search + location.hash).slice(0, MAX_URL),
      url: this.router.url.slice(0, MAX_URL),
      ref: document.referrer.slice(0, MAX_URL),
      // The id of the router's latest navigation, the navigation id in the browser's history state, and the
      // history length.  If the browser ignores pushState, the second lags the first and the third is constant.
      nav: `${this.lastNavigationId}/${history.state?.navigationId ?? '-'}/${history.length}`,
      push: describeFunction(history.pushState),
      replace: describeFunction(history.replaceState),
      // Signs of an automated browser.
      wd: navigator.webdriver ? '1' : '0',
      win: `${window.outerWidth}x${window.outerHeight}`,
      nerr: this.lastNavigationError,
      errs: String(uncaughtErrorCount),
      err: lastUncaughtError,
      // The latest router events, each "<type><navigation id>:<ms since load>[:<url, if changed>]", where
      // the type is S (start), E (end), K (skipped), C (cancel) or X (error).
      ev: this.events.join(',').slice(-MAX_EVENTS_LENGTH),
    };
    // Omit the empty values.
    return Object.fromEntries(Object.entries(report).filter(([, value]) => value !== ''));
  }
}
