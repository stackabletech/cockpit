import fs from 'node:fs';
import path from 'node:path';
import type { FullConfig, Reporter, Suite, TestCase } from '@playwright/test/reporter';

/**
 * Lists the tests that failed and then passed on a retry in the GitHub Actions
 * job summary, so flakiness is visible without reading the full log. Does
 * nothing outside GitHub Actions.
 */
export default class FlakySummaryReporter implements Reporter {
  private rootDir = '';
  private suite: Suite | undefined;

  onBegin(config: FullConfig, suite: Suite) {
    // Paths relative to the repository root, like Playwright's own output.
    this.rootDir = config.configFile ? path.dirname(config.configFile) : config.rootDir;
    this.suite = suite;
  }

  onEnd() {
    const summaryFile = process.env.GITHUB_STEP_SUMMARY;
    if (!summaryFile || !this.suite) return;

    const flaky = this.suite.allTests().filter((test) => test.outcome() === 'flaky');
    fs.appendFileSync(summaryFile, this.render(flaky));
  }

  private render(flaky: TestCase[]): string {
    if (flaky.length === 0) {
      return '### Flaky E2E tests\n\nNone.\n';
    }

    const rows = flaky.map((test) => {
      // titlePath() is ['', project, file, ...describes, title].
      const [, project, , ...titles] = test.titlePath();
      const file = path.relative(this.rootDir, test.location.file);
      const failures = test.results.filter((result) => result.status !== 'passed').length;
      return `| ${cell(project)} | ${cell(`${file}:${test.location.line}`)} | ${cell(titles.join(' › '))} | ${failures} | ${cell(firstError(test))} |`;
    });

    return [
      `### Flaky E2E tests (${flaky.length})`,
      '',
      '| Project | Location | Test | Failed attempts | First error |',
      '| --- | --- | --- | --- | --- |',
      ...rows,
      ''
    ].join('\n');
  }
}

function firstError(test: TestCase): string {
  const message = test.results.find((result) => result.error)?.error?.message ?? '';
  // Strip ANSI colours and keep the first line, the rest is the call log.
  // eslint-disable-next-line no-control-regex
  return message.replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0] ?? '';
}

function cell(text = ''): string {
  return text.replace(/\|/g, '\\|').replace(/`/g, "'");
}
