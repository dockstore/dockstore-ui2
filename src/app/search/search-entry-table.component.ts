/*
 *     Copyright 2025 OICR and UCSC
 *
 *     Licensed under the Apache License, Version 2.0 (the "License")
 *     you may not use this file except in compliance with the License
 *     You may obtain a copy of the License at
 *
 *         http://www.apache.org/licenses/LICENSE-2.0
 *
 *     Unless required by applicable law or agreed to in writing, software
 *     distributed under the License is distributed on an "AS IS" BASIS
 *     WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 *     See the License for the specific language governing permissions and
 *     limitations under the License.
 */
import { Component, EventEmitter, Input, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { MatSort, MatSortModule, Sort } from '@angular/material/sort';
import { combineLatest, Observable, Subject } from 'rxjs';
import { map, takeUntil } from 'rxjs/operators';
import { Base } from '../shared/base';
import { SearchQuery, SearchResult } from './state/search.query';
import { AdvancedSearchQuery } from './advancedsearch/state/advanced-search.query';
import { SearchService } from './state/search.service';
import { EntryType, ExtendedGA4GHService, Workflow } from 'app/shared/openapi';
import { AsyncPipe, DatePipe, DecimalPipe, KeyValuePipe, LowerCasePipe } from '@angular/common';
import TopicSelectionEnum = Workflow.TopicSelectionEnum;
import { RouterLink } from '@angular/router';
import { AiBubbleComponent } from 'app/shared/ai-bubble/ai-bubble.component';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { ExtendedModule, FlexLayoutModule } from '@ngbracket/ngx-layout';
import { RouterLinkPipe } from 'app/entry/router-link.pipe';
import { EntryToDisplayNamePipe } from 'app/shared/entry-to-display-name.pipe';
import { DescriptorLanguagePipe } from 'app/shared/entry/descriptor-language.pipe';
import { DoiBadgeComponent } from 'app/shared/entry/doi/doi-badge/doi-badge.component';
import { JoinWithEllipsesPipe } from './join-with-ellipses.pipe';
import { SearchAuthorsHtmlPipe } from './search-authors-html.pipe';
import { CloudData, CloudOptions, TagCloudComponent } from 'angular-tag-cloud-module';
import { faPlus, faMinus } from '@fortawesome/free-solid-svg-icons';
import { QueryBuilderService } from './query-builder.service';
import { EntryCategoriesComponent } from 'app/categories/entry/entry-categories.component';
import { EntryCategoriesPipe } from 'app/search/categories/entry-categories.pipe';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatOptionModule } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { FormFieldControlGroupDirective } from 'app/shared/form-field-control-group.directive';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PreviewWarningComponent } from 'app/preview-warning/preview-warning.component';
import { Dockstore } from 'app/shared/dockstore.model';
import { ThumbnailTimeSeriesGraphComponent } from '../shared/graphs/thumbnail-time-series-graph.component';

const SHOW_CATEGORIES_STORAGE_KEY = 'searchShowCategories';
const SHOW_MATCHING_TEXT_STORAGE_KEY = 'searchShowMatchingText';

export interface SortOption {
  label: string;
  sort: Sort;
}

/**
 * this component refers to search page not workflow listing search
 */

@Component({
  selector: 'app-search-entry-table',
  templateUrl: './search-entry-table.component.html',
  styleUrls: ['../shared/styles/entry-table.scss', './search-entry-table.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatProgressBarModule,
    MatTableModule,
    MatSortModule,
    MatTooltipModule,
    RouterLink,
    AiBubbleComponent,
    ExtendedModule,
    MatIconModule,
    FontAwesomeModule,
    MatPaginatorModule,
    KeyValuePipe,
    DescriptorLanguagePipe,
    SearchAuthorsHtmlPipe,
    JoinWithEllipsesPipe,
    MatCardModule,
    FlexLayoutModule,
    DatePipe,
    DecimalPipe,
    DoiBadgeComponent,
    MatFormFieldModule,
    MatOptionModule,
    MatSelectModule,
    MatCheckboxModule,
    FormFieldControlGroupDirective,
    EntryToDisplayNamePipe,
    RouterLinkPipe,
    MatDividerModule,
    TagCloudComponent,
    AsyncPipe,
    MatButtonModule,
    LowerCasePipe,
    EntryCategoriesComponent,
    EntryCategoriesPipe,
    MatChipsModule,
    PreviewWarningComponent,
    ThumbnailTimeSeriesGraphComponent,
  ],
})
export class SearchEntryTableComponent extends Base implements OnInit {
  faPlus = faPlus;
  faMinus = faMinus;
  public EntryType = EntryType;
  protected readonly TopicSelectionEnum = TopicSelectionEnum;
  protected readonly DescriptorTypeEnum = Workflow.DescriptorTypeEnum;
  protected readonly Dockstore = Dockstore;
  @Input() entryType: EntryType;
  @ViewChild(MatPaginator, { static: true }) protected paginator: MatPaginator;
  @ViewChild(MatSort, { static: true }) protected sort: MatSort;
  protected ngUnsubscribe: Subject<{}> = new Subject();
  private sortChangeCount: number = 0;
  @Output() sortChange = new EventEmitter<Sort>();

  public readonly displayedColumns = ['result'];
  public readonly columnsToDisplayWithExpand = [...this.displayedColumns, 'expand'];
  public readonly searchEverythingFriendlyNames = new Map([
    ['full_workflow_path', 'Path'],
    ['tool_path', 'Path'],
    ['workflowVersions.sourceFiles.content', 'Source Files'],
    ['tags.sourceFiles.content', 'Source Files'],
    ['description', 'Description'],
    ['labels', 'Labels'],
    ['all_authors.name', 'Authors'],
    ['topicAutomatic', 'Topic'],
    ['categories.topic', 'Category Topic'],
    ['categories.displayName', 'Category'],
    ['operation.topic', 'Operation Description'],
    ['operation.displayName', 'Operation'],
    ['topic.topic', 'Topic Description'],
    ['topic.displayName', 'Topic'],
    ['input-format.topic', 'Input Format Description'],
    ['input-format.displayName', 'Input Format'],
    ['input-data.topic', 'Input Data Description'],
    ['input-data.displayName', 'Input Data'],
    ['output-format.topic', 'Output Format Description'],
    ['output-format.displayName', 'Output Format'],
    ['output-data.topic', 'Output Data Description'],
    ['output-data.displayName', 'Output Data'],
  ]);
  public defaultSortOption: SortOption = {
    label: 'Relevance',
    sort: { active: null, direction: 'desc' },
  };
  public sortOptions: SortOption[] = [
    this.defaultSortOption,
    {
      label: 'Most Stars',
      sort: { active: 'stars_count', direction: 'desc' },
    },
    {
      label: 'Recently Updated',
      sort: { active: 'last_modified_date', direction: 'desc' },
    },
    {
      label: 'Most Used',
      sort: { active: 'executionCount', direction: 'desc' },
    },
    {
      label: 'Name, A-Z',
      sort: { active: 'normalizedName', direction: 'asc' },
    },
    {
      label: 'Name, Z-A',
      sort: { active: 'normalizedName', direction: 'desc' },
    },
    {
      label: 'Authors, A-Z',
      sort: { active: 'normalizedAuthors', direction: 'asc' },
    },
    {
      label: 'Authors, Z-A',
      sort: { active: 'normalizedAuthors', direction: 'desc' },
    },
  ];

  dataSource: MatTableDataSource<SearchResult>;
  // Whether to show the categories and the matching text excerpts in each result
  showCategories: boolean = this.loadSetting(SHOW_CATEGORIES_STORAGE_KEY);
  showMatchingText: boolean = this.loadSetting(SHOW_MATCHING_TEXT_STORAGE_KEY);
  hasSearchText$: Observable<boolean>;
  tagCloudData: Array<CloudData>;
  showTagCloudForEntryType: boolean;
  options: CloudOptions = {
    width: 500,
    height: 200,
    overflow: false,
  };

  privateNgOnInit(): Observable<Array<SearchResult>> {
    switch (this.entryType) {
      case EntryType.WORKFLOW:
        return this.searchQuery.workflows$;
      case EntryType.TOOL:
        return this.searchQuery.tools$;
      case EntryType.NOTEBOOK:
        return this.searchQuery.notebooks$;
      default:
        return null;
    }
  }

  constructor(
    private readonly searchQuery: SearchQuery,
    private readonly searchService: SearchService,
    private readonly queryBuilderService: QueryBuilderService,
    private readonly extendedGA4GHService: ExtendedGA4GHService,
    private readonly advancedSearchQuery: AdvancedSearchQuery
  ) {
    super();
    // Matching text excerpts only exist when there's a basic or advanced search term
    this.hasSearchText$ = combineLatest([this.searchQuery.searchText$, this.advancedSearchQuery.hasAdvancedSearchText$]).pipe(
      map(([searchText, hasAdvancedSearchText]) => !!searchText || hasAdvancedSearchText)
    );
  }

  ngOnInit(): void {
    this.createTagCloud(this.entryType);

    this.dataSource = new MatTableDataSource();
    this.dataSource.sort = this.sort;
    this.setSort(this.defaultSortOption.sort);
    this.dataSource.paginator = this.paginator;

    combineLatest([this.searchQuery.showTagCloud$, this.searchQuery.currentEntryType$])
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe(([showTagCloud, currentEntryType]) => {
        this.showTagCloudForEntryType = showTagCloud && currentEntryType === this.entryType;
      });

    combineLatest([this.searchQuery.pageSize$, this.searchQuery.pageIndex$, this.privateNgOnInit()])
      .pipe(takeUntil(this.ngUnsubscribe))
      .subscribe(([pageSize, pageIndex, entries]) => {
        this.dataSource.paginator.pageSize = pageSize;
        this.dataSource.paginator.pageIndex = pageIndex;
        // Must set data after paginator, just a material datatables thing.
        this.dataSource.data = entries || [];
      });
    // Don't sort on the client side.
    this.dataSource.sortData = (data: SearchResult[], sort: MatSort) => {
      return data;
    };
  }

  updatePageSizeAndIndex($event: PageEvent) {
    this.searchService.setPageSizeAndIndex($event.pageSize, $event.pageIndex);
  }

  setSort(sortValue: Sort) {
    this.sort.active = sortValue.active;
    this.sort.direction = sortValue.direction;
    this.sort.sortChange.emit(sortValue);
    // Emit a sortChange event if the user triggered the change.
    if (this.sortChangeCount++ > 0) {
      this.sortChange.emit(sortValue);
    }
  }

  setShowCategories(show: boolean) {
    this.showCategories = show;
    this.saveSetting(SHOW_CATEGORIES_STORAGE_KEY, show);
  }

  setShowMatchingText(show: boolean) {
    this.showMatchingText = show;
    this.saveSetting(SHOW_MATCHING_TEXT_STORAGE_KEY, show);
  }

  // Browser storage can be unavailable (private browsing, blocked site data), so these settings are best-effort and default to true.
  private saveSetting(key: string, value: boolean) {
    try {
      localStorage.setItem(key, String(value));
    } catch (e) {}
  }

  private loadSetting(key: string): boolean {
    try {
      return localStorage.getItem(key) !== 'false';
    } catch (e) {
      return true;
    }
  }

  createTagCloud(type: EntryType) {
    const toolQuery = this.queryBuilderService.getTagCloudQuery(type);
    this.createToolTagCloud(toolQuery);
  }

  clickTagCloudBtn(type: EntryType) {
    this.searchService.setShowTagCloud(type);
  }

  createToolTagCloud(toolQuery: string) {
    if (!this.searchService.isOnSearchPage()) {
      return;
    }
    this.extendedGA4GHService.toolsIndexSearch(toolQuery).subscribe(
      (hits: any) => {
        let weight = 10;
        let count = 0;
        if (hits && hits.aggregations && hits.aggregations.tagcloud) {
          hits.aggregations.tagcloud.buckets.forEach((tag) => {
            const theTag = {
              text: tag.key,
              weight: weight,
            };
            if (weight === 10) {
              /** just for fun...**/
              theTag['color'] = '#ffaaee';
            }
            if (count % 2 !== 0) {
              weight--;
            }
            if (!this.tagCloudData) {
              this.tagCloudData = new Array<CloudData>();
            }
            this.tagCloudData.push(theTag);
            count--;
          });
        }
      },
      (error) => {
        console.log(error);
      }
    );
  }

  tagClicked(clicked: CloudData) {
    this.searchService.searchTerm$.next(true);
    this.searchService.setSearchText(clicked.text);
    this.searchService.tagClicked$.next(true);
  }
}
