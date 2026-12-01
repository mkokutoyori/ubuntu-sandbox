export type SearchEngineMode = 'disable' | 'url' | 'header' | 'translate' | 'yt-scan' | 'yt-channel' | 'yt-pattern';

export interface SearchEngineEntry {
  readonly name: string;
  readonly hostname?: string;
  readonly url?: string;
  readonly query?: string;
  readonly safesearch?: SearchEngineMode;
  readonly safesearchStr?: string;
}

export const DEFAULT_SEARCH_ENGINES: readonly SearchEngineEntry[] = Object.freeze([
  { name: 'google', hostname: '.*\\.google\\..*', url: '^\\/((custom|search|images|videosearch|webhp)\\?)', query: 'q=', safesearch: 'url', safesearchStr: '&safe=active' },
  { name: 'yahoo', hostname: '.*\\.yahoo\\..*', url: '^\\/search(\\/video|\\/images){0,1}(\\?|;)', query: 'p=', safesearch: 'url', safesearchStr: '&vm=r' },
  { name: 'bing', hostname: '.*\\.bing\\..*', url: '^(\\/images|\\/videos)?(\\/search|\\/async|\\/asyncv2)\\?', query: 'q=', safesearch: 'header' },
  { name: 'yandex', hostname: 'yandex\\..*', url: '^\\/((|yand|images\\/|video\\/)(search)|search\\/)\\?', query: 'text=', safesearch: 'url', safesearchStr: '&family=yes' },
  { name: 'youtube', hostname: '.*youtube.*', safesearch: 'header' },
  { name: 'baidu', hostname: '.*\\.baidu\\.com', url: '^\\/s?\\?', query: 'wd=' },
  { name: 'baidu2', hostname: '.*\\.baidu\\.com', url: '^\\/(ns|q|m|i|v)\\?', query: 'word=' },
  { name: 'baidu3', hostname: 'tieba\\.baidu\\.com', url: '^\\/f\\?', query: 'kw=' },
  { name: 'vimeo', hostname: '.*vimeo.*', url: '^\\/search\\?', query: 'q=', safesearch: 'header' },
  { name: 'yt-scan-1', url: 'www.youtube.com/user/', safesearch: 'yt-scan' },
  { name: 'yt-scan-2', url: 'www.youtube.com/youtubei/v1/browse', safesearch: 'yt-scan' },
  { name: 'yt-scan-3', url: 'www.youtube.com/youtubei/v1/player', safesearch: 'yt-scan' },
  { name: 'yt-scan-4', url: 'www.youtube.com/youtubei/v1/navigator', safesearch: 'yt-scan' },
  { name: 'yt-channel', url: 'www.youtube.com/channel', safesearch: 'yt-channel' },
  { name: 'yt-pattern', url: 'youtube.com/channel/', safesearch: 'yt-pattern' },
  { name: 'twitter', hostname: 'twitter\\.com', url: '^\\/i\\/api\\/graphql\\/.*\\/UserByScreenName', query: 'variables=', safesearch: 'translate', safesearchStr: 'regex::%22screen_name%22:%22([A-Za-z0-9_]{4,15})%22::twitter.com/\\1' },
  { name: 'google-translate-1', hostname: 'translate\\.google\\..*', url: '^\\/translate', query: 'u=', safesearch: 'translate', safesearchStr: 'regex::(?:\\?|&)u=([^&]+)::\\1' },
  { name: 'google-translate-2', hostname: '.*\\.translate\\.goog', url: '^\\/', safesearch: 'translate', safesearchStr: 'case::google-translate' },
] as SearchEngineEntry[]);
