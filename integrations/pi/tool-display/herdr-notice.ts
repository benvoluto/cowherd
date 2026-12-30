export function formatHerdrNotices(markdown: string): string {
  let fence: string | undefined;
  return markdown.replace(/[^\r\n]+/g, (line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker !== null) {
      const [, delimiter, trailing] = marker;
      if (fence === undefined) fence = delimiter;
      else if (delimiter[0] === fence[0] && delimiter.length >= fence.length && trailing.trim() === '') fence = undefined;
      return line;
    }
    if (fence !== undefined) return line;
    const notice = /^[ \t]*<hc>(t\d+) ([\w.-]+) exited \(exit (\d+)\)\. Read: hc read (t\d+)<\/hc>[ \t]*$/.exec(line);
    if (notice === null) return line;
    const [, terminal, name, status, readTerminal] = notice;
    if (terminal !== readTerminal) return line;
    const label = Number(status) === 0 ? 'Worker finished' : 'Worker exited';
    return `**${label}** · \`${name}\` (\`${terminal}\`) · Exit ${status}\n\nRead output: \`hc read ${terminal}\``;
  });
}
