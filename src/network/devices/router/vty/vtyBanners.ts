export type VtyBannerReader = (kind: 'motd' | 'login' | 'exec') => string;

export interface VtyBanners {
  readonly beforeLogin: string | null;
  readonly afterLogin: string | null;
}

const joined = (...texts: readonly string[]): string | null => texts.filter((text) => text !== '').join('\n') || null;

export function iosVtyBanners(read: VtyBannerReader): VtyBanners {
  return { beforeLogin: joined(read('motd'), read('login')), afterLogin: joined(read('exec')) };
}

export function vrpVtyBanners(read: VtyBannerReader): VtyBanners {
  return { beforeLogin: joined(read('login')), afterLogin: joined(read('motd')) };
}
