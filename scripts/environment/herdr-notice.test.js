import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatHerdrNotices } from '../../integrations/pi/tool-display/herdr-notice.ts';

const notice = '  <hc>t52 proj-1b1b3487fcb54832-w2 exited (exit 1). Read: hc read t52</hc>';

test('Herdr exit notices expose the worker, exit status and read command', () => {
  assert.equal(formatHerdrNotices(notice),
    '**Worker exited** · `proj-1b1b3487fcb54832-w2` (`t52`) · Exit 1\n\nRead output: `hc read t52`');
  assert.match(formatHerdrNotices(notice.replace('exit 1', 'exit 0')), /^\*\*Worker finished\*\*/);
});

test('unknown notices and code samples stay literal', () => {
  for (const original of [`\`\`\`text\n${notice}\n\`\`\``, notice.replace('read t52', 'read t53'), '<hc>other update</hc>']) {
    assert.equal(formatHerdrNotices(original), original);
  }
});
