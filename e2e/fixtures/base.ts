import { test as base, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const RUN_ID = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
export const TEST_PREFIX = `[E2E ${RUN_ID}]`;

export interface TestIds {
  runId: string;
  prefix: string;
  companies: string[];
  projects: string[];
  tasks: string[];
  people: string[];
  scenes: string[];
  locations: string[];
  characters: string[];
  elements: string[];
  shootDays: string[];
  journalEntries: string[];
}

export interface ConsoleMessage {
  type: string;
  text: string;
  location: string;
}

export interface FailedRequest {
  url: string;
  status: number;
  statusText: string;
  method: string;
}

export interface PageHealthCheck {
  consoleErrors: ConsoleMessage[];
  failedRequests: FailedRequest[];
  knownIssues: {
    corsErrors: FailedRequest[];
    cspErrors: ConsoleMessage[];
  };
}

const KNOWN_COMPANY_ID = '2287de58-a919-48bc-aff1-46eb417eb616';
const KNOWN_PROJECT_ID = '16b4f901-5094-49b4-b7e2-89024e628fae';

export const KNOWN_IDS = {
  company: KNOWN_COMPANY_ID,
  project: KNOWN_PROJECT_ID,
};

export function uniqueName(baseName: string): string {
  return `${TEST_PREFIX} ${baseName}`;
}

export function isOurTestData(name: string): boolean {
  return name.startsWith(TEST_PREFIX) || name.startsWith('[E2E ');
}

const AUTH_FILE = path.join(__dirname, '..', '.auth', 'user.json');

export function hasAuth(): boolean {
  try {
    const data = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'));
    return data.cookies?.length > 0 || data.origins?.some((o: { localStorage?: unknown[] }) => o.localStorage?.length > 0);
  } catch {
    return false;
  }
}

type TestFixtures = {
  testIds: TestIds;
  pageHealth: PageHealthCheck;
  checkPageHealth: (page: Page, options?: { allowKnownIssues?: boolean }) => Promise<void>;
  authenticatedPage: Page;
};

export const test = base.extend<TestFixtures>({
  testIds: async ({}, use) => {
    const ids: TestIds = {
      runId: RUN_ID,
      prefix: TEST_PREFIX,
      companies: [],
      projects: [],
      tasks: [],
      people: [],
      scenes: [],
      locations: [],
      characters: [],
      elements: [],
      shootDays: [],
      journalEntries: [],
    };
    await use(ids);
  },

  pageHealth: async ({}, use) => {
    const health: PageHealthCheck = {
      consoleErrors: [],
      failedRequests: [],
      knownIssues: {
        corsErrors: [],
        cspErrors: [],
      },
    };
    await use(health);
  },

  checkPageHealth: async ({}, use) => {
    const checker = async (page: Page, options?: { allowKnownIssues?: boolean }) => {
      const errors: ConsoleMessage[] = [];
      const failedRequests: FailedRequest[] = [];

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          const isCspError = text.includes('Content Security Policy');
          const isCorsError = text.includes('CORS') || text.includes('Access-Control-Allow-Origin');
          
          if (options?.allowKnownIssues && (isCspError || isCorsError)) {
            return;
          }
          errors.push({
            type: msg.type(),
            text: text,
            location: msg.location().url || '',
          });
        }
      });

      page.on('response', (response) => {
        if (response.status() >= 400) {
          const url = response.url();
          const isCorsError = response.status() === 0 || url.includes('/counts');
          
          if (options?.allowKnownIssues && isCorsError) {
            return;
          }
          failedRequests.push({
            url: url,
            status: response.status(),
            statusText: response.statusText(),
            method: response.request().method(),
          });
        }
      });

      await page.waitForLoadState('networkidle');

      if (errors.length > 0 || failedRequests.length > 0) {
        const errorDetails = errors.map(e => `Console: ${e.text}`).join('\n');
        const requestDetails = failedRequests.map(r => `Request: ${r.method} ${r.url} - ${r.status}`).join('\n');
        throw new Error(`Page health check failed:\n${errorDetails}\n${requestDetails}`);
      }
    };
    await use(checker);
  },

  authenticatedPage: async ({ browser }, use) => {
    const authFile = path.join(__dirname, '..', '.auth', 'user.json');
    
    if (!fs.existsSync(authFile)) {
      throw new Error(
        'Authentication required. Please run auth setup first or provide E2E_EMAIL and E2E_PASSWORD.'
      );
    }

    const context = await browser.newContext({ storageState: authFile });
    const page = await context.newPage();
    await use(page);
    await context.close();
  },

});

export { expect };
export type { Page };
