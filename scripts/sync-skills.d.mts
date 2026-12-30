export function frontmatter(text: string): {
  data: { name: string; description: string };
  body: string;
};
export function expectedFiles(base?: string): Map<string, string>;
export function drift(base?: string): string[];
