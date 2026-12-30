import { execFileSync } from 'node:child_process';

const SNIPPET_WITH_OUTPUT = /^```python\n([\s\S]*?)^```\n\n\{\{output\}\}$/gm;

export function withSnippetOutputs(text: string): string {
  return text.replace(SNIPPET_WITH_OUTPUT, (_, code: string) => {
    const output = execFileSync('python3', ['-I', '-'], { input: code, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    return `\`\`\`python\n${code}\`\`\`\n\n\`\`\`text\n${output.trimEnd()}\n\`\`\``;
  });
}
