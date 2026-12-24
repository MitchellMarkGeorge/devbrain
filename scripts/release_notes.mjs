// The top of a release's notes, printed for the release workflow: `node scripts/release_notes.mjs
// v1.2.0`. GitHub adds the list of merged pull requests under it (--generate-notes), and the owner
// rewrites the draft in the user's words before publishing (docs/releasing.md, "Release notes").
//
// It says the one thing a user must know before installing that only the repository can tell: a
// release with a new migration changes each workspace's database when it opens it, and an older
// DevBrain then refuses that workspace. Plain Node, no dependencies: the release job runs it
// without installing.
import { execFileSync } from 'node:child_process';

const tag = process.argv[2];
if (!tag) {
  console.error('usage: node scripts/release_notes.mjs <tag>');
  process.exit(1);
}

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

// the release before this one: the nearest earlier tag that is an ancestor
function previousTag() {
  try {
    return git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`);
  } catch {
    return null;
  }
}

const previous = previousTag();
const lines = [];
if (previous === null) {
  lines.push('The first release of DevBrain.');
} else {
  const migrations = git(
    'diff',
    '--name-only',
    '--diff-filter=A',
    `${previous}..${tag}`,
    '--',
    'src/main/db/migrations/*.sql',
  )
    .split('\n')
    .filter(Boolean);
  if (migrations.length > 0) {
    lines.push(
      `> **Before you update:** this version updates your workspaces' databases when it opens them. A workspace opened in it can't be opened by ${previous.replace(/^v/, '')} or earlier again.`,
    );
  }
}
lines.push('', '<!-- Rewrite the list below in the words a user would use, then publish. -->');
console.log(lines.join('\n'));
