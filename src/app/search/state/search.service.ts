/*
 *    Copyright 2018 OICR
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
import { Location } from '@angular/common';
import { HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { SortDirection } from '@angular/material/sort';
import { Router } from '@angular/router';
import { transaction } from '@datorama/akita';
import { AdvancedSearchObject, initialAdvancedSearchObject } from 'app/shared/models/AdvancedSearchObject';
import { Explanation } from 'elasticsearch';
import { BehaviorSubject } from 'rxjs';
import { AlertService } from '../../shared/alert/state/alert.service';
import { searchTermLengthLimit } from '../../shared/constants';
import { Dockstore } from '../../shared/dockstore.model';
import { ImageProviderService } from '../../shared/image-provider.service';
import { SubBucket } from '../../shared/models/SubBucket';
import { ExtendedGA4GHService } from '../../shared/openapi/api/extendedGA4GH.service';
import { ProviderService } from '../../shared/provider.service';
import { DockstoreTool, EntryType, Workflow } from '../../shared/openapi';
import { SearchQuery } from './search.query';
import { SearchStore } from './search.store';
import { SearchAuthorsHtmlPipe } from '../search-authors-html.pipe';
import { TimeSeriesService } from '../../shared/timeseries.service';

export interface Hit {
  _index: string;
  _type: string;
  _id: string;
  _score: number;
  _source: any;
  _version?: number;
  _explanation?: Explanation;
  fields?: any;
  highlight?: any;
  inner_hits?: any;
  sort?: string[];
}

/**
 * Manually set these based on the fields shown by Kibana.
 * All of these should be 'aggregatable' in Kibana.
 *
 * @export
 * @enum {number}
 */
export enum SearchFields {
  VERIFIED_SOURCE = 'workflowVersions.verifiedSources.keyword',
}

interface FacetInfo {
  friendlyName: string;
  esName: string;
  tooltip?: string;
  initiallyExpanded: boolean;
  exclusive?: boolean;
  /** If set, the facet is displayed as a subsection of a parent panel with this title, along with the other facets in the same group */
  group?: string;
}

@Injectable()
export class SearchService {
  private static readonly WORKFLOWS_TAB_INDEX = 0;
  private static readonly TOOLS_TAB_INDEX = 1;
  private static readonly NOTEBOOKS_TAB_INDEX = 2;
  public static readonly NOT_AVAILABLE = 'n/a';
  private searchInfoSource = new BehaviorSubject<any>(null);
  public toSaveSearch$ = new BehaviorSubject<boolean>(false);
  public searchTerm$ = new BehaviorSubject<boolean>(false);
  public tagClicked$ = new BehaviorSubject<boolean>(false);
  public readonly expandedPanelsStorageKey = 'expandedPanels';
  searchInfo$ = this.searchInfoSource.asObservable();

  /**
   * The definition order is also the order in which facets are displayed, i.e., Category is displayed first, Language
   * is displayed second, etc.
   * @private
   */

  private getOrderedFacetInfos(tabIndex: number): Array<FacetInfo> {
    const languageGroup = tabIndex === SearchService.NOTEBOOKS_TAB_INDEX ? 'Format & Language' : 'Language';
    const facetInfos = [
      { friendlyName: 'Category', esName: 'categories.displayName.keyword', initiallyExpanded: false },
      { friendlyName: 'Operation', esName: 'operation.displayName.keyword', initiallyExpanded: false },
      { friendlyName: 'Topic', esName: 'topic.displayName.keyword', initiallyExpanded: false },
      { friendlyName: 'Input Format', esName: 'input-format.displayName.keyword', initiallyExpanded: false, group: 'Input' },
      { friendlyName: 'Input Data', esName: 'input-data.displayName.keyword', initiallyExpanded: false, group: 'Input' },
      { friendlyName: 'Output Format', esName: 'output-format.displayName.keyword', initiallyExpanded: false, group: 'Output' },
      { friendlyName: 'Output Data', esName: 'output-data.displayName.keyword', initiallyExpanded: false, group: 'Output' },
      {
        friendlyName: tabIndex === SearchService.NOTEBOOKS_TAB_INDEX ? 'Format' : 'Language',
        esName: 'descriptorType',
        initiallyExpanded: false,
        group: languageGroup,
      },
      {
        friendlyName: 'Language Versions',
        esName: 'descriptor_type_versions.keyword',
        tooltip: 'Indicates that the tool or workflow contains at least one version that is written with the workflow language version',
        initiallyExpanded: false,
        group: languageGroup,
      },
      ...(tabIndex === SearchService.NOTEBOOKS_TAB_INDEX
        ? [{ friendlyName: 'Language', esName: 'descriptorTypeSubclass', initiallyExpanded: false, group: languageGroup }]
        : []),
      {
        friendlyName: 'Engine Versions',
        esName: 'engine_versions.keyword',
        tooltip: 'The workflow engine versions required to run a workflow or tool',
        initiallyExpanded: false,
        group: languageGroup,
      },
      { friendlyName: 'Author', esName: 'all_authors.name.keyword', initiallyExpanded: false },
      { friendlyName: 'Registry', esName: 'registry', initiallyExpanded: false },
      { friendlyName: 'Source Control', esName: 'source_control_provider.keyword', initiallyExpanded: false },
      { friendlyName: 'Namespace', esName: 'namespace', initiallyExpanded: false },
      { friendlyName: 'Organization', esName: 'organization', initiallyExpanded: false },
      { friendlyName: 'Labels', esName: 'labels.value.keyword', initiallyExpanded: false },
      {
        friendlyName: 'Private Access',
        esName: 'private_access',
        tooltip: "A private tool requires authentication to view on Docker's registry website and to pull the Docker image.",
        initiallyExpanded: false,
        exclusive: true,
      },
      {
        friendlyName: 'Verified Source',
        esName: SearchFields.VERIFIED_SOURCE,
        tooltip: 'Indicates which party performed the verification process on a tool or workflow.',
        initiallyExpanded: false,
      },
      { friendlyName: 'Output File Formats', esName: 'output_file_formats.value.keyword', initiallyExpanded: false },
      {
        friendlyName: 'Verified',
        esName: 'verified',
        tooltip: 'Indicates that at least one version of a tool or workflow has been successfully run by our team or an outside party.',
        initiallyExpanded: false,
        exclusive: true,
        group: 'Verification',
      },
      {
        friendlyName: 'Verified Platforms',
        esName: 'verified_platforms.keyword',
        tooltip: 'Indicates which platform a tool or workflow (at least one version) was successfully run on.',
        initiallyExpanded: false,
        group: 'Verification',
      },
      ...(tabIndex !== SearchService.NOTEBOOKS_TAB_INDEX
        ? [
            {
              friendlyName: 'Checker Workflow',
              esName: 'has_checker',
              tooltip:
                'Checker workflows are additional workflows you can associate with a tool or workflow to ensure ' +
                'that, when given some inputs, it produces the expected outputs on a different platform other than the one it was developed on.',
              initiallyExpanded: false,
              exclusive: true,
            },
          ]
        : []),
      {
        friendlyName: 'Open Data',
        esName: 'openData',
        tooltip:
          'Indicates whether an entry can be run with no additional access permissions, potentially via an included test parameter file referencing open data.',
        initiallyExpanded: false,
        exclusive: true,
      },
      {
        friendlyName: 'Archived',
        esName: 'archived',
        initiallyExpanded: false,
        exclusive: true,
      },
      {
        friendlyName: 'Execution Metrics',
        esName: 'execution_partners.keyword',
        initiallyExpanded: false,
        group: 'Metrics',
        tooltip: 'Indicates there are execution metrics from a partner for the entry.',
      },
      {
        friendlyName: 'Validation Metrics',
        esName: 'validation_partners.keyword',
        initiallyExpanded: false,
        group: 'Metrics',
        tooltip: 'Indicates there are validation metrics from a partner for the entry.',
      },
    ];
    return facetInfos;
  }

  constructor(
    private searchStore: SearchStore,
    private searchQuery: SearchQuery,
    private providerService: ProviderService,
    private router: Router,
    private imageProviderService: ImageProviderService,
    private extendedGA4GHService: ExtendedGA4GHService,
    private alertService: AlertService,
    private searchAuthorsHtmlPipe: SearchAuthorsHtmlPipe,
    private timeSeriesService: TimeSeriesService,
    private location: Location
  ) {}

  static convertTabIndexToEntryType(index: number): 'tools' | 'workflows' | 'notebooks' | null {
    switch (index) {
      case this.WORKFLOWS_TAB_INDEX:
        return 'workflows';
      case this.TOOLS_TAB_INDEX:
        return 'tools';
      case this.NOTEBOOKS_TAB_INDEX:
        return 'notebooks';
    }
    return null;
  }

  static convertEntryTypeToTabIndex(entryType: string): number | null {
    switch (entryType) {
      case 'workflows':
        return this.WORKFLOWS_TAB_INDEX;
      case 'tools':
        return this.TOOLS_TAB_INDEX;
      case 'notebooks':
        return this.NOTEBOOKS_TAB_INDEX;
    }
    return null;
  }

  /**
   * @deprecated Currently not used because we've switched to sorting search results server-side in Elasticsearch.
   * Return a negative number if a sorts before b, positive if b sorts before a, and 0 if they are the same,
   * comparing based on the given attribute and direction
   * @param a: DockstoreTool or Workflow
   * @param b: DockstoreTool or Workflow
   * @param attribute: workflow or tool property to sort by
   * @param direction: 'asc' or 'desc'
   */
  compareAttributes(
    a: DockstoreTool | Workflow,
    b: DockstoreTool | Workflow,
    attribute: string,
    direction: SortDirection,
    entryType: EntryType
  ) {
    // For sorting tools by name, sort tool_path
    // For sorting workflows by name, sort full_workflow_path
    if (entryType === EntryType.TOOL && attribute === 'name') {
      attribute = 'tool_path';
    } else if ((entryType === EntryType.WORKFLOW || entryType == EntryType.NOTEBOOK) && attribute === 'name') {
      attribute = 'full_workflow_path';
    }
    let aVal = a[attribute];
    let bVal = b[attribute];
    const sortFactor = direction === 'asc' ? 1 : -1;

    // Transform the all_authors list to a string
    if (attribute === 'all_authors') {
      aVal = this.searchAuthorsHtmlPipe.transform(aVal, false);
      bVal = this.searchAuthorsHtmlPipe.transform(bVal, false);
    }

    // if sorting the stars column, consider 'undefined' stars to be 0
    if (attribute === 'starredUsers') {
      if (!aVal) {
        aVal = [];
      }
      if (!bVal) {
        bVal = [];
      }
    } else {
      // otherwise, regardless of sort direction, null, empty, or "not available" values go at the end
      if (!aVal || aVal === SearchService.NOT_AVAILABLE) {
        return 1;
      }
      if (!bVal || bVal === SearchService.NOT_AVAILABLE) {
        return -1;
      }
    }

    // ignore case when sorting by a string and handle characters with accents, etc
    if (typeof aVal === 'string' && typeof bVal === 'string') {
      aVal = aVal.toLowerCase();
      bVal = bVal.toLowerCase();
      return aVal.localeCompare(bVal) * sortFactor;
    } else {
      return (aVal < bVal ? -1 : aVal > bVal ? 1 : 0) * sortFactor;
    }
  }

  // Given a URL, will attempt to shorten it
  // TODO: Find another method for shortening URLs
  setShortUrl(url: string) {
    this.searchStore.update((state) => {
      return {
        ...state,
        shortUrl: url,
      };
    });
  }

  setPageSizeAndIndex(pageSize: number, pageIndex: number) {
    this.searchStore.update((state) => {
      return {
        ...state,
        pageSize: pageSize,
        pageIndex: pageIndex,
      };
    });
  }

  @transaction()
  setSearchText(text: string) {
    if (text.length > searchTermLengthLimit) {
      text = '';
      this.alertService.customDetailedError('Request Entity Too Large', 'Cannot perform search because search term is too large.');
    }
    this.searchStore.update((state) => {
      return {
        ...state,
        searchText: text,
      };
    });
    if (text) {
      this.clear();
    }
  }

  searchSuggestTerm() {
    const suggestTerm = this.searchQuery.getValue().suggestTerm;
    this.setSearchText(suggestTerm);
  }

  setShowTagCloud(entryType: EntryType) {
    this.searchStore.update((state) => {
      return {
        ...state,
        showTagCloud: !(this.searchQuery.getValue().showTagCloud && this.searchQuery.getValue().currentEntryType === entryType),
        currentEntryType: entryType,
      };
    });
  }

  /**
   * Separates the 'hits' object into 'toolHits', 'workflowHits', and 'notebookHits'
   * Also sets up provider information
   * @param {Array<any>} hits
   * @param {number} query_size
   * @memberof SearchService
   */
  filterEntry(hits: Array<Hit>, query_size: number): [Array<Hit>, Array<Hit>, Array<Hit>] {
    const workflowHits = [];
    const toolHits = [];
    const notebookHits = [];
    hits.forEach((hit) => {
      hit['_source'] = this.providerService.setUpProvider(hit['_source']);
      if (workflowHits.length + toolHits.length + notebookHits.length < query_size - 1) {
        if (hit['_index'] === 'tools') {
          hit['_source'] = this.imageProviderService.setUpImageProvider(hit['_source']);
          toolHits.push(hit);
        } else if (hit['_index'] === 'workflows') {
          workflowHits.push(hit);
        } else if (hit['_index'] === 'notebooks') {
          notebookHits.push(hit);
        }
      }
    });
    return [toolHits, workflowHits, notebookHits];
  }

  setHits(toolHits: Array<Hit>, workflowHits: Array<Hit>, notebookHits: Array<Hit>) {
    this.processHits(toolHits, workflowHits, notebookHits);

    this.searchStore.update((state) => {
      return {
        ...state,
        toolhit: toolHits,
        workflowhit: workflowHits,
        notebookhit: notebookHits,
      };
    });
  }

  private processHits(toolHits: Array<Hit>, workflowHits: Array<Hit>, notebookHits: Array<Hit>) {
    // Adjust each time series to the current time and desired sample count.
    const now = new Date();
    const sampleCount = 12;
    const hits = [...toolHits, ...workflowHits, ...notebookHits];
    hits.forEach((hit) => {
      const timeSeries = hit._source.weeklyExecutionCounts;
      if (timeSeries) {
        hit._source.weeklyExecutionCounts = this.timeSeriesService.adjustTimeSeries(timeSeries, now, sampleCount);
      }
    });
    hits.forEach((hit) => {
      const timeSeries = hit._source.monthlyExecutionCounts;
      if (timeSeries) {
        hit._source.monthlyExecutionCounts = this.timeSeriesService.adjustTimeSeries(timeSeries, now, sampleCount);
      }
    });
  }

  setFilterKeys(filters: Map<string, Set<string>>) {
    this.searchStore.update((state) => {
      return {
        ...state,
        filterKeys: filters ? Array.from(filters.keys()) : [],
      };
    });
  }

  /**
   * Whether the browser is currently showing the search page. Checks the browser's URL rather than the router's,
   * because they can disagree (for example, if a client ignores pushState), and the browser's URL is what becomes
   * the referrer of a request. Use it to avoid sending _search requests from anywhere but the search page.
   */
  isOnSearchPage(): boolean {
    const path = this.location.path().split(/[?#]/)[0];
    return path === '/search' || path.startsWith('/search/');
  }

  suggestSearchTerm(searchText: string) {
    if (!this.isOnSearchPage()) {
      return;
    }
    const body = {
      suggest: {
        do_you_mean: {
          prefix: searchText,
          term: {
            field: 'description',
          },
        },
      },
    };
    this.extendedGA4GHService.toolsIndexSearch(JSON.stringify(body)).subscribe(
      (hits) => {
        const suggestions: Array<any> = hits['suggest']['do_you_mean'][0].options;
        if (suggestions.length > 0) {
          this.setSuggestTerm(suggestions[0].text);
        } else {
          this.setSuggestTerm('');
        }
      },
      (error) => console.log(error)
    );
  }

  setSuggestTerm(suggestTerm: string) {
    this.searchStore.update((state) => {
      return {
        ...state,
        suggestTerm: suggestTerm,
      };
    });
  }

  setAutoCompleteTerms(hits: any) {
    let autocompleteTerms;
    try {
      autocompleteTerms = hits.aggregations.autocomplete.buckets.map((term) => term.key);
    } catch (error) {
      console.error('Could not retrieve autocomplete terms');
      autocompleteTerms = [];
    }
    this.searchStore.update((state) => {
      return {
        ...state,
        autocompleteTerms: autocompleteTerms,
      };
    });
  }

  setFacetAutocompleteTerms(hits: any) {
    const autocompleteTerms = [];
    const maxTerms = 3;
    for (let i = 0; i <= maxTerms; i++) {
      if (hits[i]) {
        autocompleteTerms.push(hits[i]);
      }
    }
    this.searchStore.update((state) => {
      return {
        ...state,
        facetAutocompleteTerms: autocompleteTerms,
      };
    });
  }

  /**
   * By default, bodybuilder will create a aggregation name called agg_<aggregationType>_<fieldToAggregate>
   * This converts it to just <fieldToAggregate>
   * @param {string} aggregationName the default aggregation name
   * @returns {string} the fieldToAggregate
   * @memberof SearchService
   */
  aggregationNameToTerm(aggregationName: string): string {
    return aggregationName.replace('agg_terms_', '');
  }

  setSearchInfo(searchInfo) {
    this.searchInfoSource.next(searchInfo);
  }

  // Given a search info object, will create the permalink for the current search
  createPermalinks(searchInfo): string[] {
    // For local testing, use LOCAL_URI, else use HOSTNAME
    const url = `${Dockstore.HOSTNAME}/search`;
    let httpParams = new HttpParams();
    const filter = searchInfo.filter;
    filter.forEach((value, key) => {
      value.forEach((subBucket) => {
        httpParams = httpParams.append(key, subBucket);
      });
    });
    httpParams = httpParams.append('entryType', searchInfo.entryType);
    if (searchInfo.searchValues) {
      httpParams = httpParams.append('search', searchInfo.searchValues);
    } else {
      const advSearchKeys = Object.keys(searchInfo.advancedSearchObject);
      for (let index = 0; index < advSearchKeys.length; index++) {
        const key = advSearchKeys[index];
        const val = searchInfo.advancedSearchObject[key];
        if ((key.includes('Filter') || key === 'searchMode') && val !== '') {
          httpParams = httpParams.append(key, val);
        }
      }
    }
    return [url, httpParams.toString()];
  }

  handleLink(linkArray: Array<string>, currentLocation: string) {
    this.router.navigateByUrl('search?' + linkArray[1], currentLocation == '/search' ? { replaceUrl: true } : {});
    this.setShortUrl(linkArray[0] + '?' + linkArray[1]);
  }

  reset() {
    // If we simply set the search text to '', and the current value is '', the associated observable won't produce a new value and the basic search component text box won't be reset.
    // Avoid the above by first setting the search text to a different "blankish" value.
    this.setSearchText(' ');
    this.setSearchText('');

    this.router.navigateByUrl('search');
  }

  sortByAlphabet(orderedArray, orderMode): any {
    orderedArray = orderedArray.sort((a, b) => {
      if (!a.key) {
        return 1;
      }
      if (!b.key) {
        return -1;
      }
      if (orderMode) {
        return a.key.toLowerCase().localeCompare(b.key.toLowerCase());
      } else {
        return b.key.toLowerCase().localeCompare(a.key.toLowerCase());
      }
    });
    return orderedArray;
  }

  sortByCount(orderedArray, orderMode): any {
    orderedArray = orderedArray.sort((a, b) => {
      if (a.value < b.value) {
        return !orderMode ? 1 : -1;
      } else if (a.value === b.value) {
        return a.key > b.key ? 1 : -1;
      } else {
        return !orderMode ? -1 : 1;
      }
    });
    return orderedArray;
  }

  parseOrderBy(key, sortModeMap): any {
    let order: any;
    if (sortModeMap.has(key)) {
      switch (sortModeMap.get(key).SortBy) {
        case true: {
          order = {
            _count: sortModeMap.get(key).CountOrderBy ? 'asc' : 'desc',
          };
          break;
        }
        case false: {
          order = {
            _term: sortModeMap.get(key).AlphabetOrderBy ? 'asc' : 'desc',
          };
          break;
        }
        default: {
          order = {
            _count: 'desc',
          };
          break;
        }
      }
    } else {
      order = {
        _count: 'desc',
      };
    }
    return order;
  }

  /**
   * This handles selection of one filter, either taking it out from the list of active filters
   * or adding it if not present
   * @param category
   * @param categoryValue
   * @param filter
   */
  handleFilters(category: string, categoryValue: string | number, filters: Map<string, Set<string>>) {
    if (typeof categoryValue === 'number') {
      categoryValue = String(categoryValue);
    }
    if (filters.has(category) && filters.get(category).has(categoryValue)) {
      filters.get(category).delete(categoryValue);
      // wipe out the category if empty
      if (filters.get(category).size === 0) {
        filters.delete(category);
      }
    } else {
      if (!filters.has(category)) {
        filters.set(category, new Set<string>());
      }
      filters.get(category).add(categoryValue);
    }
    this.setFilterKeys(filters);
    return filters;
  }

  updateFiltersFromParameter(category: string, categoryValue: string, filters: Map<string, Set<string>>): Map<string, Set<string>> {
    if (typeof categoryValue === 'number') {
      categoryValue = String(categoryValue);
    }
    if (!filters.has(category)) {
      filters.set(category, new Set<string>());
    }
    filters.get(category).add(categoryValue);
    return filters;
  }

  sortCategoryValue(valueMap: any, sortMode: boolean, orderMode: boolean): any {
    let orderedArray = <any>[];
    valueMap.forEach((value, key) => {
      orderedArray.push({
        key: key,
        value: value,
      });
    });
    if (!sortMode) {
      orderedArray = this.sortByAlphabet(orderedArray, orderMode);
    } else {
      orderedArray = this.sortByCount(orderedArray, orderMode);
    }
    const tempMap: Map<string, string> = new Map<string, string>();
    orderedArray.forEach((entry) => {
      tempMap.set(entry.key, entry.value);
    });
    return tempMap;
  }

  // Initialization Functions
  initializeCommonBucketStubs(tabIndex: number) {
    return new Map(this.getOrderedFacetInfos(tabIndex).map((facetInfo) => [facetInfo.friendlyName, facetInfo.esName]));
  }

  initializeFriendlyNames(tabIndex: number) {
    return new Map(this.getOrderedFacetInfos(tabIndex).map((facetInfo) => [facetInfo.esName, facetInfo.friendlyName]));
  }

  initializeToolTips(tabIndex: number) {
    return new Map(
      this.getOrderedFacetInfos(tabIndex)
        .filter((facetInfo) => facetInfo.tooltip)
        .map((facetInfo) => [facetInfo.esName, facetInfo.tooltip])
    );
  }

  /**
   * Map of facet ES name to the title of the group that the facet is displayed in, for facets that are grouped
   */
  initializeFacetGroups(tabIndex: number): Map<string, string> {
    return new Map(
      this.getOrderedFacetInfos(tabIndex)
        .filter((facetInfo) => facetInfo.group)
        .map((facetInfo) => [facetInfo.esName, facetInfo.group])
    );
  }

  /**
   * The key of the expansion panel that displays the specified facet: the facet's own key, or a group key if the facet is grouped
   */
  static getFacetPanelId(esName: string, facetGroups: Map<string, string>): string {
    const group = facetGroups.get(esName);
    return group ? SearchService.getGroupPanelId(group) : esName;
  }

  static getGroupPanelId(group: string): string {
    return 'group:' + group;
  }

  initializeEntryOrder(tabIndex: number) {
    return new Map(this.getOrderedFacetInfos(tabIndex).map((facetInfo) => [facetInfo.esName, new SubBucket()]));
  }

  /**
   * Initialize expanded panels to default state or restore previous state from local storage
   */
  initializeExpandedPanels(tabIndex: number) {
    // Use the "canned" facet information to determine which panels should be expanded
    const facetInfos = this.getOrderedFacetInfos(tabIndex);
    const expandedPanels = new Map(facetInfos.map((facetInfo) => [facetInfo.esName, facetInfo.initiallyExpanded]));
    // A group panel is initially expanded if any of its facets is
    facetInfos
      .filter((facetInfo) => facetInfo.group)
      .forEach((facetInfo) => {
        const groupPanelId = SearchService.getGroupPanelId(facetInfo.group);
        expandedPanels.set(groupPanelId, expandedPanels.get(groupPanelId) || facetInfo.initiallyExpanded);
      });
    // Override with any stored values
    const storedValue = localStorage.getItem(this.expandedPanelsStorageKey);
    if (storedValue) {
      const storedMap = new Map<string, boolean>(JSON.parse(storedValue));
      storedMap.forEach((expanded: boolean, key: string) => expandedPanels.set(key, expanded));
    }
    return expandedPanels;
  }

  /**
   * Generate a list of terms which use "must" filters
   * Example: Results returned can be private or public but never both
   * @memberof SearchService
   */
  initializeExclusiveFilters(tabIndex: number): Array<string> {
    return this.getOrderedFacetInfos(tabIndex)
      .filter((facetInfo) => facetInfo.exclusive)
      .map((facetInfo) => facetInfo.esName);
  }

  // Functions called from HTML
  /**
   * Returns true if either basic search is set and has results, or advanced search is set
   * (though not just the searchMode, which is set by default)
   */
  hasSearchText(advancedSearchObject: AdvancedSearchObject, searchTerm: boolean, hits: any) {
    let advSearchSet;
    if (!advancedSearchObject) {
      advSearchSet = false;
    } else {
      advSearchSet =
        advancedSearchObject.ANDSplitFilter ||
        advancedSearchObject.ANDNoSplitFilter ||
        advancedSearchObject.ORFilter ||
        advancedSearchObject.NOTFilter;
    }
    return this.hasResults(searchTerm, hits) || advSearchSet;
  }

  /**
   * Returns true if basic search has no results
   */
  noResults(searchTerm: boolean, hits: Hit[]) {
    return searchTerm && hits && hits.length === 0;
  }

  /**
   * Returns true if basic search has results
   */
  hasResults(searchTerm: boolean, hits: Hit[]) {
    return searchTerm && hits && hits.length > 0;
  }

  /**
   * Returns true if at least one filter is set
   */
  hasFilters(filters: Map<string, Set<string>>) {
    let count = 0;
    filters.forEach((filter) => {
      count += filter.size;
    });
    return count > 0;
  }

  /**
   * Returns true if any search filters have been applied, false otherwise
   */
  hasNarrowedSearch(advancedSearchObject: any, searchTerm: boolean, hits: any, filters: Map<string, Set<string>>) {
    return this.hasSearchText(advancedSearchObject, searchTerm, hits) || this.hasFilters(filters);
  }

  setAdvancedSearch(advancedSearch: AdvancedSearchObject): void {
    this.searchStore.update((state) => {
      return {
        ...state,
        advancedSearch: { ...advancedSearch },
        searchText: '',
      };
    });
  }

  saveCurrentTab(index: number) {
    this.searchStore.update((state) => {
      return {
        ...state,
        currentTabIndex: index,
      };
    });
  }

  /**
   * This navigates to the correct page and clears all facets, search text, and advanced search
   */
  saveCurrentTabAndClear(index: number) {
    this.router.navigateByUrl('search?entryType=' + SearchService.convertTabIndexToEntryType(index) + '&searchMode=files');
  }

  goToCleanSearch() {
    this.router.navigateByUrl('search');
  }

  clear(): void {
    this.searchStore.update((state) => {
      return {
        ...state,
        advancedSearch: { ...initialAdvancedSearchObject },
      };
    });
  }
}
