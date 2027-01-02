let imageCarriesOpenSshServer = false;

export function __setImageShipsOpenSshServer(shipped: boolean): void { imageCarriesOpenSshServer = shipped; }

export function imageShipsOpenSshServer(): boolean { return imageCarriesOpenSshServer; }

export function withOpenSshServerInImage<T>(shipped: boolean, build: () => T): T {
  const usual = imageCarriesOpenSshServer;
  imageCarriesOpenSshServer = shipped;
  try {
    return build();
  } finally {
    imageCarriesOpenSshServer = usual;
  }
}
