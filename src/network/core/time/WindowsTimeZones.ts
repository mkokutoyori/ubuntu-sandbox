import { TimeZone } from './TimeZone';
import { isDaylightSavingAt, standardOffsetMinutes } from './TimeZoneRegistry';

export interface WindowsTimeZone {
  readonly id: string;
  readonly iana: string;
  readonly nom: string;
  readonly regions?: readonly string[];
}

export const WINDOWS_TIME_ZONES: ReadonlyArray<WindowsTimeZone> = [
  { id: 'UTC', iana: 'Etc/UTC', nom: 'Coordinated Universal Time', regions: [
    'Etc/GMT'
  ] },
  { id: 'Dateline Standard Time', iana: 'Etc/GMT+12', nom: 'International Date Line West' },
  { id: 'UTC-11', iana: 'Etc/GMT+11', nom: 'Coordinated Universal Time-11', regions: [
    'Pacific/Pago_Pago', 'Pacific/Niue', 'Pacific/Midway'
  ] },
  { id: 'Aleutian Standard Time', iana: 'America/Adak', nom: 'Aleutian Islands' },
  { id: 'Hawaiian Standard Time', iana: 'Pacific/Honolulu', nom: 'Hawaii', regions: [
    'Pacific/Rarotonga', 'Pacific/Tahiti', 'Etc/GMT+10'
  ] },
  { id: 'Marquesas Standard Time', iana: 'Pacific/Marquesas', nom: 'Marquesas Islands' },
  { id: 'Alaskan Standard Time', iana: 'America/Anchorage', nom: 'Alaska', regions: [
    'America/Juneau', 'America/Metlakatla', 'America/Nome', 'America/Sitka', 'America/Yakutat'
  ] },
  { id: 'UTC-09', iana: 'Etc/GMT+9', nom: 'Coordinated Universal Time-09', regions: [
    'Pacific/Gambier'
  ] },
  { id: 'Pacific Standard Time (Mexico)', iana: 'America/Tijuana', nom: 'Baja California' },
  { id: 'UTC-08', iana: 'Etc/GMT+8', nom: 'Coordinated Universal Time-08', regions: [
    'Pacific/Pitcairn'
  ] },
  { id: 'Pacific Standard Time', iana: 'America/Los_Angeles', nom: 'Pacific Time (US & Canada)', regions: [
    'America/Vancouver'
  ] },
  { id: 'US Mountain Standard Time', iana: 'America/Phoenix', nom: 'Arizona', regions: [
    'America/Creston', 'America/Dawson_Creek', 'America/Fort_Nelson', 'America/Hermosillo', 'Etc/GMT+7'
  ] },
  { id: 'Mountain Standard Time (Mexico)', iana: 'America/Mazatlan', nom: 'Chihuahua, La Paz, Mazatlan' },
  { id: 'Mountain Standard Time', iana: 'America/Denver', nom: 'Mountain Time (US & Canada)', regions: [
    'America/Edmonton', 'America/Cambridge_Bay', 'America/Inuvik', 'America/Ciudad_Juarez', 'America/Boise'
  ] },
  { id: 'Central America Standard Time', iana: 'America/Guatemala', nom: 'Central America', regions: [
    'America/Belize', 'America/Costa_Rica', 'Pacific/Galapagos', 'America/Tegucigalpa', 'America/Managua',
    'America/El_Salvador', 'Etc/GMT+6'
  ] },
  { id: 'Central Standard Time', iana: 'America/Chicago', nom: 'Central Time (US & Canada)', regions: [
    'America/Winnipeg', 'America/Rankin_Inlet', 'America/Resolute', 'America/Matamoros', 'America/Ojinaga',
    'America/Indiana/Knox', 'America/Indiana/Tell_City', 'America/Menominee', 'America/North_Dakota/Beulah',
    'America/North_Dakota/Center', 'America/North_Dakota/New_Salem'
  ] },
  { id: 'Easter Island Standard Time', iana: 'Pacific/Easter', nom: 'Easter Island' },
  { id: 'Central Standard Time (Mexico)', iana: 'America/Mexico_City', nom: 'Guadalajara, Mexico City, Monterrey', regions: [
    'America/Bahia_Banderas', 'America/Merida', 'America/Monterrey', 'America/Chihuahua'
  ] },
  { id: 'Canada Central Standard Time', iana: 'America/Regina', nom: 'Saskatchewan', regions: [
    'America/Swift_Current'
  ] },
  { id: 'SA Pacific Standard Time', iana: 'America/Bogota', nom: 'Bogota, Lima, Quito, Rio Branco', regions: [
    'America/Rio_Branco', 'America/Eirunepe', 'America/Coral_Harbour', 'America/Guayaquil', 'America/Jamaica',
    'America/Cayman', 'America/Panama', 'America/Lima', 'Etc/GMT+5'
  ] },
  { id: 'Eastern Standard Time (Mexico)', iana: 'America/Cancun', nom: 'Chetumal' },
  { id: 'Eastern Standard Time', iana: 'America/New_York', nom: 'Eastern Time (US & Canada)', regions: [
    'America/Nassau', 'America/Toronto', 'America/Iqaluit', 'America/Detroit', 'America/Indiana/Petersburg',
    'America/Indiana/Vincennes', 'America/Indiana/Winamac', 'America/Kentucky/Monticello', 'America/Louisville'
  ] },
  { id: 'Haiti Standard Time', iana: 'America/Port-au-Prince', nom: 'Haiti' },
  { id: 'Cuba Standard Time', iana: 'America/Havana', nom: 'Havana' },
  { id: 'US Eastern Standard Time', iana: 'America/Indianapolis', nom: 'Indiana (East)', regions: [
    'America/Indiana/Marengo', 'America/Indiana/Vevay'
  ] },
  { id: 'Turks And Caicos Standard Time', iana: 'America/Grand_Turk', nom: 'Turks and Caicos' },
  { id: 'Atlantic Standard Time', iana: 'America/Halifax', nom: 'Atlantic Time (Canada)', regions: [
    'Atlantic/Bermuda', 'America/Glace_Bay', 'America/Goose_Bay', 'America/Moncton', 'America/Thule'
  ] },
  { id: 'Venezuela Standard Time', iana: 'America/Caracas', nom: 'Caracas' },
  { id: 'Central Brazilian Standard Time', iana: 'America/Cuiaba', nom: 'Cuiaba', regions: [
    'America/Campo_Grande'
  ] },
  { id: 'SA Western Standard Time', iana: 'America/La_Paz', nom: 'Georgetown, La Paz, Manaus, San Juan', regions: [
    'America/Antigua', 'America/Anguilla', 'America/Aruba', 'America/Barbados', 'America/St_Barthelemy',
    'America/Kralendijk', 'America/Manaus', 'America/Boa_Vista', 'America/Porto_Velho', 'America/Blanc-Sablon',
    'America/Curacao', 'America/Dominica', 'America/Santo_Domingo', 'America/Grenada', 'America/Guadeloupe',
    'America/Guyana', 'America/St_Kitts', 'America/St_Lucia', 'America/Marigot', 'America/Martinique',
    'America/Montserrat', 'America/Puerto_Rico', 'America/Lower_Princes', 'America/Port_of_Spain',
    'America/St_Vincent', 'America/Tortola', 'America/St_Thomas', 'Etc/GMT+4'
  ] },
  { id: 'Pacific SA Standard Time', iana: 'America/Santiago', nom: 'Santiago' },
  { id: 'Newfoundland Standard Time', iana: 'America/St_Johns', nom: 'Newfoundland' },
  { id: 'Tocantins Standard Time', iana: 'America/Araguaina', nom: 'Araguaina' },
  { id: 'E. South America Standard Time', iana: 'America/Sao_Paulo', nom: 'Brasilia' },
  { id: 'SA Eastern Standard Time', iana: 'America/Cayenne', nom: 'Cayenne, Fortaleza', regions: [
    'Antarctica/Rothera', 'Antarctica/Palmer', 'America/Fortaleza', 'America/Belem', 'America/Maceio',
    'America/Recife', 'America/Santarem', 'Atlantic/Stanley', 'America/Paramaribo', 'Etc/GMT+3'
  ] },
  { id: 'Paraguay Standard Time', iana: 'America/Asuncion', nom: 'Asuncion' },
  { id: 'Argentina Standard Time', iana: 'America/Buenos_Aires', nom: 'City of Buenos Aires', regions: [
    'America/Argentina/La_Rioja', 'America/Argentina/Rio_Gallegos', 'America/Argentina/Salta',
    'America/Argentina/San_Juan', 'America/Argentina/San_Luis', 'America/Argentina/Tucuman',
    'America/Argentina/Ushuaia', 'America/Catamarca', 'America/Cordoba', 'America/Jujuy', 'America/Mendoza'
  ] },
  { id: 'Greenland Standard Time', iana: 'America/Godthab', nom: 'Greenland' },
  { id: 'Montevideo Standard Time', iana: 'America/Montevideo', nom: 'Montevideo' },
  { id: 'Magallanes Standard Time', iana: 'America/Punta_Arenas', nom: 'Punta Arenas' },
  { id: 'Saint Pierre Standard Time', iana: 'America/Miquelon', nom: 'Saint Pierre and Miquelon' },
  { id: 'Bahia Standard Time', iana: 'America/Bahia', nom: 'Salvador' },
  { id: 'UTC-02', iana: 'Etc/GMT+2', nom: 'Coordinated Universal Time-02', regions: [
    'America/Noronha', 'Atlantic/South_Georgia'
  ] },
  { id: 'Azores Standard Time', iana: 'Atlantic/Azores', nom: 'Azores', regions: [
    'America/Scoresbysund'
  ] },
  { id: 'Cape Verde Standard Time', iana: 'Atlantic/Cape_Verde', nom: 'Cabo Verde Is.', regions: [
    'Etc/GMT+1'
  ] },
  { id: 'GMT Standard Time', iana: 'Europe/London', nom: 'Dublin, Edinburgh, Lisbon, London', regions: [
    'Atlantic/Canary', 'Atlantic/Faeroe', 'Europe/Guernsey', 'Europe/Dublin', 'Europe/Isle_of_Man',
    'Europe/Jersey', 'Europe/Lisbon', 'Atlantic/Madeira'
  ] },
  { id: 'Greenwich Standard Time', iana: 'Atlantic/Reykjavik', nom: 'Monrovia, Reykjavik', regions: [
    'Africa/Ouagadougou', 'Africa/Abidjan', 'Africa/Accra', 'America/Danmarkshavn', 'Africa/Banjul',
    'Africa/Conakry', 'Africa/Bissau', 'Africa/Monrovia', 'Africa/Bamako', 'Africa/Nouakchott',
    'Atlantic/St_Helena', 'Africa/Freetown', 'Africa/Dakar', 'Africa/Lome'
  ] },
  { id: 'W. Europe Standard Time', iana: 'Europe/Berlin', nom: 'Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna', regions: [
    'Europe/Andorra', 'Europe/Vienna', 'Europe/Zurich', 'Europe/Busingen', 'Europe/Gibraltar', 'Europe/Rome',
    'Europe/Vaduz', 'Europe/Luxembourg', 'Europe/Monaco', 'Europe/Malta', 'Europe/Amsterdam', 'Europe/Oslo',
    'Europe/Stockholm', 'Arctic/Longyearbyen', 'Europe/San_Marino', 'Europe/Vatican'
  ] },
  { id: 'Central Europe Standard Time', iana: 'Europe/Budapest', nom: 'Belgrade, Bratislava, Budapest, Ljubljana, Prague', regions: [
    'Europe/Tirane', 'Europe/Prague', 'Europe/Podgorica', 'Europe/Belgrade', 'Europe/Ljubljana',
    'Europe/Bratislava'
  ] },
  { id: 'Romance Standard Time', iana: 'Europe/Paris', nom: 'Brussels, Copenhagen, Madrid, Paris', regions: [
    'Europe/Brussels', 'Europe/Copenhagen', 'Europe/Madrid', 'Africa/Ceuta'
  ] },
  { id: 'Morocco Standard Time', iana: 'Africa/Casablanca', nom: 'Casablanca', regions: [
    'Africa/El_Aaiun'
  ] },
  { id: 'Sao Tome Standard Time', iana: 'Africa/Sao_Tome', nom: 'Sao Tome' },
  { id: 'Central European Standard Time', iana: 'Europe/Warsaw', nom: 'Sarajevo, Skopje, Warsaw, Zagreb', regions: [
    'Europe/Sarajevo', 'Europe/Zagreb', 'Europe/Skopje'
  ] },
  { id: 'W. Central Africa Standard Time', iana: 'Africa/Lagos', nom: 'West Central Africa', regions: [
    'Africa/Luanda', 'Africa/Porto-Novo', 'Africa/Kinshasa', 'Africa/Bangui', 'Africa/Brazzaville',
    'Africa/Douala', 'Africa/Algiers', 'Africa/Libreville', 'Africa/Malabo', 'Africa/Niamey', 'Africa/Ndjamena',
    'Africa/Tunis', 'Etc/GMT-1'
  ] },
  { id: 'Jordan Standard Time', iana: 'Asia/Amman', nom: 'Amman' },
  { id: 'GTB Standard Time', iana: 'Europe/Bucharest', nom: 'Athens, Bucharest', regions: [
    'Asia/Nicosia', 'Asia/Famagusta', 'Europe/Athens'
  ] },
  { id: 'Middle East Standard Time', iana: 'Asia/Beirut', nom: 'Beirut' },
  { id: 'Egypt Standard Time', iana: 'Africa/Cairo', nom: 'Cairo' },
  { id: 'E. Europe Standard Time', iana: 'Europe/Chisinau', nom: 'Chisinau' },
  { id: 'Syria Standard Time', iana: 'Asia/Damascus', nom: 'Damascus' },
  { id: 'West Bank Standard Time', iana: 'Asia/Hebron', nom: 'Gaza, Hebron', regions: [
    'Asia/Gaza'
  ] },
  { id: 'South Africa Standard Time', iana: 'Africa/Johannesburg', nom: 'Harare, Pretoria', regions: [
    'Africa/Bujumbura', 'Africa/Gaborone', 'Africa/Lubumbashi', 'Africa/Maseru', 'Africa/Blantyre',
    'Africa/Maputo', 'Africa/Kigali', 'Africa/Mbabane', 'Africa/Lusaka', 'Africa/Harare', 'Etc/GMT-2'
  ] },
  { id: 'FLE Standard Time', iana: 'Europe/Kiev', nom: 'Helsinki, Kyiv, Riga, Sofia, Tallinn, Vilnius', regions: [
    'Europe/Mariehamn', 'Europe/Sofia', 'Europe/Tallinn', 'Europe/Helsinki', 'Europe/Vilnius', 'Europe/Riga'
  ] },
  { id: 'Israel Standard Time', iana: 'Asia/Jerusalem', nom: 'Jerusalem' },
  { id: 'Kaliningrad Standard Time', iana: 'Europe/Kaliningrad', nom: 'Kaliningrad' },
  { id: 'Sudan Standard Time', iana: 'Africa/Khartoum', nom: 'Khartoum' },
  { id: 'Libya Standard Time', iana: 'Africa/Tripoli', nom: 'Tripoli' },
  { id: 'Namibia Standard Time', iana: 'Africa/Windhoek', nom: 'Windhoek' },
  { id: 'Arabic Standard Time', iana: 'Asia/Baghdad', nom: 'Baghdad' },
  { id: 'Turkey Standard Time', iana: 'Europe/Istanbul', nom: 'Istanbul' },
  { id: 'Arab Standard Time', iana: 'Asia/Riyadh', nom: 'Kuwait, Riyadh', regions: [
    'Asia/Bahrain', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Aden'
  ] },
  { id: 'Belarus Standard Time', iana: 'Europe/Minsk', nom: 'Minsk' },
  { id: 'Russian Standard Time', iana: 'Europe/Moscow', nom: 'Moscow, St. Petersburg', regions: [
    'Europe/Kirov', 'Europe/Simferopol'
  ] },
  { id: 'E. Africa Standard Time', iana: 'Africa/Nairobi', nom: 'Nairobi', regions: [
    'Antarctica/Syowa', 'Africa/Djibouti', 'Africa/Asmera', 'Africa/Addis_Ababa', 'Indian/Comoro',
    'Indian/Antananarivo', 'Africa/Mogadishu', 'Africa/Dar_es_Salaam', 'Africa/Kampala', 'Indian/Mayotte',
    'Etc/GMT-3'
  ] },
  { id: 'Iran Standard Time', iana: 'Asia/Tehran', nom: 'Tehran' },
  { id: 'Arabian Standard Time', iana: 'Asia/Dubai', nom: 'Abu Dhabi, Muscat', regions: [
    'Asia/Muscat', 'Etc/GMT-4'
  ] },
  { id: 'Astrakhan Standard Time', iana: 'Europe/Astrakhan', nom: 'Astrakhan, Ulyanovsk', regions: [
    'Europe/Ulyanovsk'
  ] },
  { id: 'Azerbaijan Standard Time', iana: 'Asia/Baku', nom: 'Baku' },
  { id: 'Russia Time Zone 3', iana: 'Europe/Samara', nom: 'Izhevsk, Samara' },
  { id: 'Mauritius Standard Time', iana: 'Indian/Mauritius', nom: 'Port Louis', regions: [
    'Indian/Reunion', 'Indian/Mahe'
  ] },
  { id: 'Saratov Standard Time', iana: 'Europe/Saratov', nom: 'Saratov' },
  { id: 'Georgian Standard Time', iana: 'Asia/Tbilisi', nom: 'Tbilisi' },
  { id: 'Volgograd Standard Time', iana: 'Europe/Volgograd', nom: 'Volgograd' },
  { id: 'Caucasus Standard Time', iana: 'Asia/Yerevan', nom: 'Yerevan' },
  { id: 'Afghanistan Standard Time', iana: 'Asia/Kabul', nom: 'Kabul' },
  { id: 'West Asia Standard Time', iana: 'Asia/Tashkent', nom: 'Ashgabat, Tashkent', regions: [
    'Antarctica/Mawson', 'Asia/Oral', 'Asia/Almaty', 'Asia/Aqtau', 'Asia/Aqtobe', 'Asia/Atyrau',
    'Asia/Qostanay', 'Indian/Maldives', 'Indian/Kerguelen', 'Asia/Dushanbe', 'Asia/Ashgabat', 'Asia/Samarkand',
    'Etc/GMT-5'
  ] },
  { id: 'Ekaterinburg Standard Time', iana: 'Asia/Yekaterinburg', nom: 'Ekaterinburg' },
  { id: 'Pakistan Standard Time', iana: 'Asia/Karachi', nom: 'Islamabad, Karachi' },
  { id: 'India Standard Time', iana: 'Asia/Calcutta', nom: 'Chennai, Kolkata, Mumbai, New Delhi' },
  { id: 'Sri Lanka Standard Time', iana: 'Asia/Colombo', nom: 'Sri Jayawardenepura' },
  { id: 'Nepal Standard Time', iana: 'Asia/Katmandu', nom: 'Kathmandu' },
  { id: 'Central Asia Standard Time', iana: 'Asia/Bishkek', nom: 'Astana', regions: [
    'Antarctica/Vostok', 'Asia/Urumqi', 'Indian/Chagos', 'Etc/GMT-6'
  ] },
  { id: 'Bangladesh Standard Time', iana: 'Asia/Dhaka', nom: 'Dhaka', regions: [
    'Asia/Thimphu'
  ] },
  { id: 'Omsk Standard Time', iana: 'Asia/Omsk', nom: 'Omsk' },
  { id: 'Myanmar Standard Time', iana: 'Asia/Rangoon', nom: 'Yangon (Rangoon)', regions: [
    'Indian/Cocos'
  ] },
  { id: 'SE Asia Standard Time', iana: 'Asia/Bangkok', nom: 'Bangkok, Hanoi, Jakarta', regions: [
    'Antarctica/Davis', 'Indian/Christmas', 'Asia/Jakarta', 'Asia/Pontianak', 'Asia/Phnom_Penh',
    'Asia/Vientiane', 'Asia/Saigon', 'Etc/GMT-7'
  ] },
  { id: 'Altai Standard Time', iana: 'Asia/Barnaul', nom: 'Barnaul, Gorno-Altaysk' },
  { id: 'W. Mongolia Standard Time', iana: 'Asia/Hovd', nom: 'Hovd' },
  { id: 'North Asia Standard Time', iana: 'Asia/Krasnoyarsk', nom: 'Krasnoyarsk', regions: [
    'Asia/Novokuznetsk'
  ] },
  { id: 'N. Central Asia Standard Time', iana: 'Asia/Novosibirsk', nom: 'Novosibirsk' },
  { id: 'Tomsk Standard Time', iana: 'Asia/Tomsk', nom: 'Tomsk' },
  { id: 'China Standard Time', iana: 'Asia/Shanghai', nom: 'Beijing, Chongqing, Hong Kong, Urumqi', regions: [
    'Asia/Hong_Kong', 'Asia/Macau'
  ] },
  { id: 'North Asia East Standard Time', iana: 'Asia/Irkutsk', nom: 'Irkutsk' },
  { id: 'Singapore Standard Time', iana: 'Asia/Singapore', nom: 'Kuala Lumpur, Singapore', regions: [
    'Asia/Brunei', 'Asia/Makassar', 'Asia/Kuala_Lumpur', 'Asia/Kuching', 'Asia/Manila', 'Etc/GMT-8'
  ] },
  { id: 'W. Australia Standard Time', iana: 'Australia/Perth', nom: 'Perth' },
  { id: 'Taipei Standard Time', iana: 'Asia/Taipei', nom: 'Taipei' },
  { id: 'Ulaanbaatar Standard Time', iana: 'Asia/Ulaanbaatar', nom: 'Ulaanbaatar' },
  { id: 'Aus Central W. Standard Time', iana: 'Australia/Eucla', nom: 'Eucla' },
  { id: 'Transbaikal Standard Time', iana: 'Asia/Chita', nom: 'Chita' },
  { id: 'Tokyo Standard Time', iana: 'Asia/Tokyo', nom: 'Osaka, Sapporo, Tokyo', regions: [
    'Asia/Jayapura', 'Pacific/Palau', 'Asia/Dili', 'Etc/GMT-9'
  ] },
  { id: 'North Korea Standard Time', iana: 'Asia/Pyongyang', nom: 'Pyongyang' },
  { id: 'Korea Standard Time', iana: 'Asia/Seoul', nom: 'Seoul' },
  { id: 'Yakutsk Standard Time', iana: 'Asia/Yakutsk', nom: 'Yakutsk', regions: [
    'Asia/Khandyga'
  ] },
  { id: 'Cen. Australia Standard Time', iana: 'Australia/Adelaide', nom: 'Adelaide', regions: [
    'Australia/Broken_Hill'
  ] },
  { id: 'AUS Central Standard Time', iana: 'Australia/Darwin', nom: 'Darwin' },
  { id: 'E. Australia Standard Time', iana: 'Australia/Brisbane', nom: 'Brisbane', regions: [
    'Australia/Lindeman'
  ] },
  { id: 'AUS Eastern Standard Time', iana: 'Australia/Sydney', nom: 'Canberra, Melbourne, Sydney', regions: [
    'Australia/Melbourne'
  ] },
  { id: 'West Pacific Standard Time', iana: 'Pacific/Port_Moresby', nom: 'Guam, Port Moresby', regions: [
    'Antarctica/DumontDUrville', 'Pacific/Truk', 'Pacific/Guam', 'Pacific/Saipan', 'Etc/GMT-10'
  ] },
  { id: 'Tasmania Standard Time', iana: 'Australia/Hobart', nom: 'Hobart', regions: [
    'Antarctica/Macquarie'
  ] },
  { id: 'Vladivostok Standard Time', iana: 'Asia/Vladivostok', nom: 'Vladivostok', regions: [
    'Asia/Ust-Nera'
  ] },
  { id: 'Lord Howe Standard Time', iana: 'Australia/Lord_Howe', nom: 'Lord Howe Island' },
  { id: 'Bougainville Standard Time', iana: 'Pacific/Bougainville', nom: 'Bougainville Island' },
  { id: 'Russia Time Zone 10', iana: 'Asia/Srednekolymsk', nom: 'Chokurdakh' },
  { id: 'Magadan Standard Time', iana: 'Asia/Magadan', nom: 'Magadan' },
  { id: 'Norfolk Standard Time', iana: 'Pacific/Norfolk', nom: 'Norfolk Island' },
  { id: 'Sakhalin Standard Time', iana: 'Asia/Sakhalin', nom: 'Sakhalin' },
  { id: 'Central Pacific Standard Time', iana: 'Pacific/Guadalcanal', nom: 'Solomon Is., New Caledonia', regions: [
    'Antarctica/Casey', 'Pacific/Ponape', 'Pacific/Kosrae', 'Pacific/Noumea', 'Pacific/Efate', 'Etc/GMT-11'
  ] },
  { id: 'Russia Time Zone 11', iana: 'Asia/Kamchatka', nom: 'Anadyr, Petropavlovsk-Kamchatsky', regions: [
    'Asia/Anadyr'
  ] },
  { id: 'New Zealand Standard Time', iana: 'Pacific/Auckland', nom: 'Auckland, Wellington', regions: [
    'Antarctica/McMurdo'
  ] },
  { id: 'UTC+12', iana: 'Etc/GMT-12', nom: 'Coordinated Universal Time+12', regions: [
    'Pacific/Tarawa', 'Pacific/Majuro', 'Pacific/Kwajalein', 'Pacific/Nauru', 'Pacific/Funafuti',
    'Pacific/Wake', 'Pacific/Wallis'
  ] },
  { id: 'Fiji Standard Time', iana: 'Pacific/Fiji', nom: 'Fiji' },
  { id: 'Chatham Islands Standard Time', iana: 'Pacific/Chatham', nom: 'Chatham Islands' },
  { id: 'UTC+13', iana: 'Etc/GMT-13', nom: 'Coordinated Universal Time+13', regions: [
    'Pacific/Enderbury', 'Pacific/Fakaofo'
  ] },
  { id: 'Tonga Standard Time', iana: 'Pacific/Tongatapu', nom: 'Nuku\'alofa' },
  { id: 'Samoa Standard Time', iana: 'Pacific/Apia', nom: 'Samoa' },
  { id: 'Line Islands Standard Time', iana: 'Pacific/Kiritimati', nom: 'Kiritimati Island', regions: [
    'Etc/GMT-14'
  ] },
];

const ZONE_BY_IANA: ReadonlyMap<string, WindowsTimeZone> = new Map(WINDOWS_TIME_ZONES.flatMap(
  (zone) => [zone.iana, ...(zone.regions ?? [])].map((iana): [string, WindowsTimeZone] => [iana, zone]),
));

export function windowsZoneNameAt(iana: string, atMs: number): string {
  const zone = windowsZoneOf(iana);
  if (zone.id === 'UTC') return 'Coordinated Universal Time';
  const parsed = TimeZone.parse(zone.iana);
  return parsed !== null && isDaylightSavingAt(parsed, atMs)
    ? zone.id.replace(/Standard Time$/, 'Daylight Time')
    : zone.id;
}

export function windowsZoneById(id: string): WindowsTimeZone | undefined {
  return WINDOWS_TIME_ZONES.find((z) => z.id.toLowerCase() === id.toLowerCase());
}

export function windowsZoneOf(iana: string): WindowsTimeZone {
  return ZONE_BY_IANA.get(iana) ?? WINDOWS_TIME_ZONES[0];
}

export function windowsStandardOffset(zone: WindowsTimeZone, atMs: number): string {
  const parsed = TimeZone.parse(zone.iana);
  const minutes = parsed === null ? 0 : standardOffsetMinutes(parsed, atMs);
  const abs = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export function windowsZoneDisplayName(zone: WindowsTimeZone, atMs: number): string {
  return `(UTC${windowsStandardOffset(zone, atMs)}) ${zone.nom}`;
}

export function windowsZonesInOrder(atMs: number): WindowsTimeZone[] {
  const offsetOf = (zone: WindowsTimeZone): number => {
    const parsed = TimeZone.parse(zone.iana);
    return parsed === null ? 0 : standardOffsetMinutes(parsed, atMs);
  };
  return WINDOWS_TIME_ZONES
    .map((zone) => ({ zone, offset: offsetOf(zone) }))
    .sort((a, b) => a.offset - b.offset || (a.zone.nom < b.zone.nom ? -1 : 1))
    .map(({ zone }) => zone);
}

export function windowsZonesNamed(matches: (name: string) => boolean): WindowsTimeZone[] {
  return WINDOWS_TIME_ZONES.filter((zone) => matches(zone.id) || matches(zone.id.replace(/Standard Time$/, 'Daylight Time')));
}
