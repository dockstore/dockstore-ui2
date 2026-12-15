import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { LoopReportService } from './loop-report.service';

describe('LoopReportService', () => {
  let service: LoopReportService;
  let httpMock: HttpTestingController;
  let now: number;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(LoopReportService);
    httpMock = TestBed.inject(HttpTestingController);
    now = 1000;
    spyOn(performance, 'now').and.callFake(() => now);
  });

  afterEach(() => httpMock.verify());

  function create(times: number, msApart: number) {
    for (let i = 0; i < times; i++) {
      now += msApart;
      service.searchPageCreated();
    }
  }

  it('should not report when the search page is created at a normal rate', () => {
    create(100, 1000);
    httpMock.expectNone(() => true);
  });

  it('should report once when the search page is created rapidly', () => {
    create(19, 10);
    httpMock.expectNone(() => true);
    create(200, 10);
    const request = httpMock.expectOne((req) => req.url === '/robots.txt');
    const params = request.request.params;
    expect(params.get('loopReport')).toBe('1');
    expect(params.get('n')).toBe('20');
    expect(params.get('nav')).toMatch(/^\d+\/[-\d]+\/\d+$/);
    expect(params.get('push')).toBe('native');
    expect(request.request.urlWithParams.length).toBeLessThan(8000);
    request.flush('');
  });

  it('should report at most twice', () => {
    create(20, 10);
    now += 60000;
    create(20, 10);
    now += 60000;
    create(20, 10);
    const requests = httpMock.match((req) => req.url === '/robots.txt');
    expect(requests.length).toBe(2);
    expect(requests[1].request.params.get('loopReport')).toBe('2');
  });
});
