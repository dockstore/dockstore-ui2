import { AsyncPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { Observable, Subject } from 'rxjs';
import { filter, map, mergeMap, takeUntil } from 'rxjs/operators';
import { BannerComponent } from './banner/banner.component';
import { ChangeUsernameBannerComponent } from './changeUsernameBanner/changeUsernameBanner.component';
import { FooterComponent } from './footer/footer.component';
import { NavbarComponent } from './navbar/navbar.component';
import { SitewideNotificationsComponent } from './notifications/sitewide-notifications.component';
import { AlertService } from './shared/alert/state/alert.service';
import { currentPrivacyPolicyVersion, currentTOSVersion } from './shared/constants';
import { Dockstore } from './shared/dockstore.model';
import { LoopReportService } from './shared/loop-report.service';
import { User } from './shared/openapi/model/user';
import { TrackLoginService } from './shared/track-login.service';
import { UserQuery } from './shared/user/user.query';
import { TosBannerQuery } from './tosBanner/state/tos-banner.query';
import { TosBannerService } from './tosBanner/state/tos-banner.service';
import { TosBannerComponent } from './tosBanner/tos-banner.component';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    TosBannerComponent,
    ChangeUsernameBannerComponent,
    SitewideNotificationsComponent,
    BannerComponent,
    NavbarComponent,
    RouterOutlet,
    FooterComponent,
    AsyncPipe,
  ],
})
export class AppComponent implements OnInit, OnDestroy {
  public isLoggedIn$: Observable<boolean>;
  public dismissedLatestTOS$: Observable<User.TosversionEnum>;
  public dismissedLatestPrivacyPolicy$: Observable<User.PrivacyPolicyVersionEnum>;
  public displayLoggedInTOSBanner$: Observable<boolean>;
  public currentTOSVersion: User.TosversionEnum = currentTOSVersion;
  public currentPrivacyPolicyVersion: User.PrivacyPolicyVersionEnum = currentPrivacyPolicyVersion;
  public isUsernameChangeRequired$: Observable<boolean>;

  constructor(
    private router: Router,
    private activatedRoute: ActivatedRoute,
    private titleService: Title,
    private alertService: AlertService,
    private trackLoginService: TrackLoginService,
    private tosBannerQuery: TosBannerQuery,
    private tosBannerService: TosBannerService,
    private userQuery: UserQuery,
    // Injected so that it is created at startup and records router events from the beginning.
    _loopReportService: LoopReportService
  ) {
    this.injectGoogleTagManagerScript();
  }

  private unsubscribe = new Subject<void>();

  ngOnInit() {
    this.isLoggedIn$ = this.trackLoginService.isLoggedIn$;
    this.dismissedLatestTOS$ = this.tosBannerQuery.dismissedLatestTOS$;
    this.dismissedLatestPrivacyPolicy$ = this.tosBannerQuery.dismissedLatestPrivacyPolicy$;
    this.displayLoggedInTOSBanner$ = this.tosBannerQuery.displayLoggedInTOSBanner$;
    this.isUsernameChangeRequired$ = this.userQuery.isUsernameChangeRequired$;
    this.userQuery.user$.pipe().subscribe((user) => {
      if (user && (user.privacyPolicyVersion !== this.currentPrivacyPolicyVersion || user.tosversion !== this.currentTOSVersion)) {
        this.tosBannerService.setDisplayLoggedInTOSBanner(true);
      } else {
        this.tosBannerService.setDisplayLoggedInTOSBanner(false);
      }
    });

    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        map(() => {
          let route = this.activatedRoute;
          while (route.firstChild) {
            route = route.firstChild;
          }
          return route;
        }),
        mergeMap((route) => route.data)
      )
      .pipe(takeUntil(this.unsubscribe))
      .subscribe((event) => {
        this.titleService.setTitle(event['title']);
        this.alertService.clearEverything();
      });
  }

  ngOnDestroy(): void {
    this.unsubscribe.next();
    this.unsubscribe.complete();
  }

  /**
   * This injects the google tag manager script into the index.html HEAD.
   * Injecting it is slower than having it in the HTML, but because the Google Tag Manager ID changes,
   * we would've needed multiple index.html and multiple builds.
   * The initial page load time will always be inaccurate but we have lighthouse to check that.
   * @private
   * @memberof AppComponent
   */
  private injectGoogleTagManagerScript() {
    const googleTagManagerId = Dockstore.GOOGLE_TAG_MANAGER_ID;
    const script = document.createElement('script');
    script.innerHTML = `(function(w, d, s, l, i) {
      w[l] = w[l] || [];
      w[l].push({
        'gtm.start': new Date().getTime(),
        event: 'gtm.js'
      });
      var f = d.getElementsByTagName(s)[0],
        j = d.createElement(s),
        dl = l != 'dataLayer' ? '&l=' + l : '';
      j.async = true;
      j.src =
        'https://www.googletagmanager.com/gtm.js?id=' + i + dl;
      f.parentNode.insertBefore(j, f);
    })(window, document, 'script', 'dataLayer', '${googleTagManagerId}')`;
    document.head.appendChild(script);
  }
}
