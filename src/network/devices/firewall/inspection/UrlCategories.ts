import { DEFAULT_SEARCH_ENGINES } from './SearchEngines';

export type UrlCategoryId = number;

export const UNRATED_CATEGORY: UrlCategoryId = 0;

export const FORTIGUARD_CATEGORIES: ReadonlyMap<UrlCategoryId, string> = new Map<UrlCategoryId, string>([
  [0, 'Unrated'],
  [1, 'Drug Abuse'],
  [2, 'Alternative Beliefs'],
  [3, 'Hacking'],
  [4, 'Illegal or Unethical'],
  [5, 'Discrimination'],
  [6, 'Explicit Violence'],
  [7, 'Abortion'],
  [8, 'Other Adult Materials'],
  [9, 'Advocacy Organizations'],
  [11, 'Gambling'],
  [12, 'Extremist Groups'],
  [13, 'Nudity and Risque'],
  [14, 'Pornography'],
  [15, 'Dating'],
  [16, 'Weapons (Sales)'],
  [17, 'Advertising'],
  [18, 'Brokerage and Trading'],
  [19, 'Freeware and Software Downloads'],
  [20, 'Games'],
  [23, 'Web-based Email'],
  [24, 'File Sharing and Storage'],
  [25, 'Streaming Media and Download'],
  [26, 'Malicious Websites'],
  [28, 'Entertainment'],
  [29, 'Arts and Culture'],
  [30, 'Education'],
  [31, 'Finance and Banking'],
  [33, 'Health and Wellness'],
  [34, 'Job Search'],
  [35, 'Medicine'],
  [36, 'News and Media'],
  [37, 'Social Networking'],
  [38, 'Political Organizations'],
  [39, 'Reference'],
  [40, 'Global Religion'],
  [41, 'Search Engines and Portals'],
  [42, 'Shopping'],
  [43, 'General Organizations'],
  [44, 'Society and Lifestyles'],
  [46, 'Sports'],
  [47, 'Travel'],
  [48, 'Personal Vehicles'],
  [49, 'Business'],
  [50, 'Information and Computer Security'],
  [51, 'Government and Legal Organizations'],
  [52, 'Information Technology'],
  [53, 'Armed Forces'],
  [54, 'Dynamic Content'],
  [55, 'Meaningless Content'],
  [56, 'Web Hosting'],
  [57, 'Marijuana'],
  [58, 'Folklore'],
  [59, 'Proxy Avoidance'],
  [61, 'Phishing'],
  [62, 'Plagiarism'],
  [63, 'Sex Education'],
  [64, 'Alcohol'],
  [65, 'Tobacco'],
  [66, 'Lingerie and Swimsuit'],
  [67, 'Sports Hunting and War Games'],
  [68, 'Web Chat'],
  [69, 'Instant Messaging'],
  [70, 'Newsgroups and Message Boards'],
  [71, 'Digital Postcards'],
  [72, 'Peer-to-peer File Sharing'],
  [75, 'Internet Radio and TV'],
  [76, 'Internet Telephony'],
  [77, 'Child Education'],
  [78, 'Real Estate'],
  [79, 'Restaurant and Dining'],
  [80, 'Personal Websites and Blogs'],
  [81, 'Secure Websites'],
  [82, 'Content Servers'],
  [83, 'Child Sexual Abuse'],
  [84, 'Web-based Applications'],
  [85, 'Domain Parking'],
  [86, 'Spam URLs'],
  [87, 'Personal Privacy'],
  [88, 'Dynamic DNS'],
  [89, 'Auction'],
  [90, 'Newly Observed Domain'],
  [91, 'Newly Registered Domain'],
  [92, 'Charitable Organizations'],
  [93, 'Remote Access'],
  [94, 'Web Analytics'],
  [95, 'Online Meeting'],
  [96, 'Terrorism'],
  [97, 'URL Shortening'],
  [98, 'Crypto Mining'],
  [99, 'Potentially Unwanted Program'],
  [100, 'Artificial Intelligence Technology'],
  [101, 'Cryptocurrency'],
]);

export const CUSTOM_CATEGORIES: ReadonlyMap<UrlCategoryId, string> = new Map<UrlCategoryId, string>([
  [140, 'custom1'],
  [141, 'custom2'],
]);

const GAMBLING = 11;
const GAMES = 20;
const STREAMING_MEDIA = 25;
const SOCIAL_NETWORKING = 37;
const SEARCH_ENGINES = 41;
const INFORMATION_TECHNOLOGY = 52;
const OTHER_ADULT_MATERIALS = 8;

interface RatedDomains {
  readonly category: UrlCategoryId;
  readonly domains: readonly string[];
}

const RATED_DOMAINS: readonly RatedDomains[] = Object.freeze([
  { category: SOCIAL_NETWORKING, domains: ['social.example', 'reseau.example', 'lab-social.test', 'twitter.com'] },
  { category: GAMBLING, domains: ['casino.example', 'paris-sportifs.example'] },
  { category: GAMES, domains: ['jeux.example', 'games.example', 'lab-games.test'] },
  { category: OTHER_ADULT_MATERIALS, domains: ['adulte.example', 'lab-adult.test'] },
  { category: STREAMING_MEDIA, domains: ['youtube.com', 'vimeo.com'] },
  { category: INFORMATION_TECHNOLOGY, domains: ['fortinet.com'] },
]);

const RESERVED_NAMES: readonly string[] = [
  'test', 'example', 'invalid', 'localhost', 'example.com', 'example.net', 'example.org',
  'local', 'lan', 'internal', 'home.arpa',
];

const RESERVED_ADDRESSES: readonly RegExp[] = [
  /^10\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^127\./,
  /^192\.0\.2\./, /^198\.51\.100\./, /^203\.0\.113\./, /^198\.1[89]\./,
  /^\[2001:db8:/i, /^\[f[cd]/i,
];

const belongsTo = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

function isReservedForLabs(host: string): boolean {
  return RESERVED_NAMES.some(name => belongsTo(host, name)) || RESERVED_ADDRESSES.some(range => range.test(host));
}

export function categoryOfDomain(declared: string): UrlCategoryId {
  const host = declared.toLowerCase().replace(/\.$/, '').replace(/(?<=[^:]):\d+$/, '');
  const rated = RATED_DOMAINS.find(entry => entry.domains.some(domain => belongsTo(host, domain)));
  if (rated !== undefined) return rated.category;
  if (DEFAULT_SEARCH_ENGINES.some(engine => engine.hostname !== undefined && new RegExp(`^(?:${engine.hostname})$`).test(host))) return SEARCH_ENGINES;
  return isReservedForLabs(host) ? INFORMATION_TECHNOLOGY : UNRATED_CATEGORY;
}

export function categoryName(id: UrlCategoryId): string {
  return FORTIGUARD_CATEGORIES.get(id) ?? CUSTOM_CATEGORIES.get(id) ?? 'Unknown';
}
