/// <reference types="vitest" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

let minified = false;
let base = '/';

const oneByteChunks = (): Plugin => ({
  name: 'one-byte-chunks',
  configResolved(config) {
    minified = config.build.minify !== false;
    base = config.base;
  },
  generateBundle(_options, bundle) {
    if (!minified) return;
    for (const [name, file] of Object.entries(bundle)) {
      const wide = file.type === 'chunk' ? /[^\0-\xff]/.exec(file.code) : null;
      if (wide !== null) this.error(`${name} holds U+${wide[0].charCodeAt(0).toString(16)}: the browser would keep the whole chunk in two bytes per character`);
    }
  },
});

const PLATFORM_CODE = [
  'linuxPlatform', 'TerminalModal', 'TerminalManager', 'sessionFactory', 'LinuxTerminalSession', 'ciscoPlatform', 'CiscoTerminalSession',
  'windowsPlatform', 'WindowsTerminalSession', 'huaweiPlatform', 'HuaweiTerminalSession', 'genericPlatform', 'fortigatePlatform',
  'FortiTerminalSession', 'asaPlatform', 'AsaTerminalSession', 'topologySerializer', 'oracleEngine',
];

const TRANSFORMED_AHEAD = [
  './src/main.tsx', './src/network/devices/platforms/*Platform.ts', './src/terminal/sessions/*TerminalSession.ts', './src/terminal/sessions/TerminalManager.ts',
  './src/components/network/TerminalModal.tsx', './src/store/topologySerializer.ts', './src/adapters/oracle/oracleEngine.ts',
];

const downloadedAhead = (): Plugin => ({
  name: 'downloaded-ahead',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const chunks = Object.values(bundle ?? {}).filter((file) => file.type === 'chunk');
      const reached = new Set(PLATFORM_CODE.map((name) => {
        const root = chunks.find((chunk) => chunk.name === name);
        return root === undefined ? this.error(`no chunk is named ${name}`) : root.fileName;
      }));
      for (const fileName of reached) {
        for (const imported of chunks.find((chunk) => chunk.fileName === fileName)?.imports ?? []) reached.add(imported);
      }
      return [...reached].filter((fileName) => !html.includes(fileName))
        .map((fileName) => ({ tag: 'link', attrs: { rel: 'prefetch', as: 'script', crossorigin: true, href: `${base}${fileName}` }, injectTo: 'head' as const }));
    },
  },
});

const LOADED_UP_FRONT_IN_TESTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\/src\/(?:network\/devices\/linux\/oracleClientHooks|shell\/registerDefaults)\.ts$/, "import '@/adapters/oracle/oracleEngine';"],
  [/\/src\/store\/topologySerializer\.ts$/, "import '@/network/devices/platforms/allPlatforms';"],
  [/\/src\/terminal\/sessions\/sessionFactory\.ts$/, "import * as everySession from './allSessions';\nprovideSessions(everySession);"],
];

const loadedUpFrontInTests = (): Plugin => ({
  name: 'loaded-up-front-in-tests',
  apply: () => process.env.VITEST === 'true' && process.env.LOADED_ON_DEMAND !== 'true',
  transform(code, id) {
    const added = LOADED_UP_FRONT_IN_TESTS.filter(([file]) => file.test(id)).map(([, statement]) => statement);
    return added.length === 0 ? null : { code: [code, ...added, ''].join('\n'), map: null };
  },
});

// https://vitejs.dev/config/
export default defineConfig(() => ({
  server: {
    host: '127.0.0.1',
    port: 8080,
    warmup: { clientFiles: process.env.VITEST === 'true' ? [] : TRANSFORMED_AHEAD },
  },
  plugins: [react(), oneByteChunks(), downloadedAhead(), loadedUpFrontInTests()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Provide Node.js Buffer polyfill for the browser.
  // Domain network entities (EthernetFrame, IPv4Packet, ICMPPacket, ARPService)
  // use Buffer for binary data manipulation.
  define: {
    global: 'globalThis',
  },
  esbuild: { charset: 'ascii' },
  build: {
    minify: 'esbuild',
    target: ['chrome87', 'edge88', 'firefox79', 'safari14.1'],
  },
  test: {
    globals: true,
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 30000,
    include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    // Automatic reset of shared singletons before every test (rapport 08,
    // item #51) — see the file for what this deliberately does and doesn't
    // cover. Additive: existing per-file manual resets are untouched and
    // remain harmless no-ops when this backstop already did the work.
    setupFiles: ['./src/__tests__/setupGlobalState.ts'],
    experimental: {
      fsModuleCache: true,
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.d.ts',
        '**/__tests__/**',
        'src/bash/grammar/**',
        'src/**/index.ts',
      ],
      thresholds: {
        'src/network/protocols/ssh/**': {
          lines: 85,
          functions: 85,
          statements: 85,
          branches: 75,
        },
        // Le moteur ACL est le composant de securite central du
        // simulateur et n'etait sous AUCUN seuil : dix-neuf constats
        // d'audit y ont vecu sous 83 tests verts (AUDIT-ACL-CISCO.md).
        //
        // Releve via `vitest run --coverage` sur les suites qui exercent
        // reellement ces fichiers (acl|nat|ipsec|vty|security|firewall|
        // ipv6|scenario + src/__tests__/audit/), 298 fichiers :
        //   ACLEngine.ts      76.97 / 68.75 / 93.65 / 81.86
        //   Ipv6AclEngine.ts  71.73 / 63.04 / 80.00 / 81.81
        //   (stmts / branches / funcs / lines)
        // Les seuils sont poses SOUS ces nombres : la suite complete
        // exerce strictement plus de chemins, elle les passe donc.
        //
        // Ce sont des planchers anti-regression, pas un satisfecit :
        // 68 % de branches sur un moteur de filtrage reste faible, et
        // c'est precisement dans les branches non couvertes que vivaient
        // les sept defauts d'ouverture. A remonter.
        'src/network/devices/router/ACLEngine.ts': {
          lines: 78,
          functions: 88,
          statements: 72,
          branches: 64,
        },
        'src/network/devices/router/Ipv6AclEngine.ts': {
          lines: 78,
          functions: 75,
          statements: 68,
          branches: 58,
        },
        // Measured via `vitest run --coverage src/__tests__/unit/database/
        // src/__tests__/unit/terminal/subshells/rman/` (Oracle's own unit
        // suites, excluding the debug/*.debug.test.ts transcript dumps):
        // database/oracle ~86.6/69.05/93.66/89.67 (stmts/branches/funcs/lines),
        // database/engine's weakest subdir (catalog) ~73.38/61.16/80.39/79.04.
        // Thresholds are set with margin below those numbers so the full CI
        // suite (which exercises strictly more code paths than this subset)
        // clears them comfortably.
        'src/database/oracle/**': {
          lines: 85,
          functions: 85,
          statements: 80,
          branches: 65,
        },
        'src/database/engine/**': {
          lines: 75,
          functions: 75,
          statements: 70,
          branches: 55,
        },
      },
    },
  },
}));
