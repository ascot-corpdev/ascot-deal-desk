# Making this repository private: what would change

This repository is public. This note sets out what would change, and what would not, if it were made private, so the
owner can decide. **Nothing has been changed: the repository is still public and no setting has been touched.**

Each statement about GitHub was checked against GitHub's own documentation on 13 and 14 December 2026 (links at the end).
Each is marked **[GitHub docs]** when the documentation says it, **[expected]** when it follows from how git or GitHub
generally works but no GitHub page says it in those words, and **[not verified]** when it couldn't be checked and
should be checked in the settings before relying on it.

## In short

| | Stays public (today) | Made private |
| --- | --- | --- |
| The code and its history | Anyone can read and copy them | Only people given access. What was public stays in existing copies (below) |
| GitHub Pages copy of the site | Works | **On a free plan: taken offline at once.** On a paid plan: keeps working |
| Cloudflare copy of the site | Works | Unchanged |
| Supabase (the data) | Protected by its own sign-in and permissions | Unchanged |
| GitHub Actions (tests, publishing, keepalive, backup) | Free, no limit for these | Counted against a monthly allowance (about 2,000 to 3,000 minutes on free and team plans) |
| Encrypted backup artifacts (if GitHub backups are on) | Downloadable by anyone signed in to GitHub | Only people with access |
| Branch and environment rules | Available | Not available on a free plan |

The tracker's data is never in the repository. It sits in Supabase, behind its own sign-in and row-level security,
whichever way this is decided. Making the repository private hides the code and the backups; it does not make the
data any safer than it already is, and it does not take back anything that has already been public.

## First: which GitHub plan is this on?

Most of the answers below depend on it, and it isn't known here. To find it:

- **Repository owned by an organisation:** the organisation's page > **Settings** > **Billing and licensing** (only an
  organisation owner sees this). The plan is named there: Free, Team or Enterprise.
- **Repository owned by a personal account:** your profile picture > **Settings** > **Billing and licensing**: Free
  or Pro.

The menu names above are as GitHub shows them now and may move **[not verified]**.

## GitHub Pages

- **Free plan (personal account or organisation):** Pages works only for public repositories. If the repository is
  made private, "any published GitHub Pages site will be automatically unpublished" **[GitHub docs]**. In practice,
  the GitHub Pages address (`https://<owner>.github.io/<repository>/`) stops working at the moment of the switch, and
  everyone using it must move to the Cloudflare copy (README, section 4a) first. From then on every merge would end
  red at its publish step, because the repository can no longer publish to Pages; the tests still run and the site
  isn't touched, but each run shows a failure until the site and publish jobs are taken out of the workflow **[expected]**.
- **Pro (personal), Team or Enterprise Cloud (organisation):** Pages works in private repositories **[GitHub docs]**.
  The site itself stays open to anyone on the internet, as now, "if your plan or organization allows it"
  **[GitHub docs]**. Only Enterprise Cloud can limit the site to people with access to the repository **[GitHub docs]**.
  The site being reachable is not a data risk: without a valid login it shows nothing, because Supabase refuses
  every read.
- **The publishing step uses GitHub's `github-pages` environment.** On a free plan, a private repository can't use
  environments at all, and "any configured protection rules or environment secrets will be ignored" **[GitHub docs]**.
  With Pages unpublished anyway on a free plan this changes nothing more. On Pro or Team, environments work in
  private repositories, and deployment branches (the "only main may publish" rule, README section 4) are available
  for private repositories on Pro or Team too **[GitHub docs]**, so the rule keeps applying.
- **Custom domain:** none is set up here (the README uses the `github.io` address). If one is ever added, GitHub
  says to remove or update its DNS records before making the repository private **[GitHub docs]**.

## GitHub Actions

- **Minutes.** Today the workflows (tests and publishing on every pull request and merge, the daily keepalive, the
  weekly backup when switched on) run free, because standard GitHub runners are free for public repositories
  **[GitHub docs]**. In a private repository they use the plan's monthly allowance, which GitHub now states in dollars:
  $12 on Free, $18 on Pro and Team, $300 on Enterprise Cloud **[GitHub docs]**. At GitHub's own rate for a standard
  Linux runner ($0.006 a minute, the rate it uses to say $300 covers 50,000 minutes) that is about 2,000 minutes a
  month on Free and 3,000 on Pro or Team **[GitHub docs, arithmetic ours]**. Without a payment method on file, runs are
  blocked once the allowance is used **[GitHub docs]**; the allowance resets each billing cycle **[GitHub docs]**.
  How long the tests take: **Actions > Tests**, any recent run, shows its duration. As a rough guide, the tests take 20 to
  25 minutes today, so each change costs about 50 (once for the pull request, once for the merge), and the free
  allowance covers about 40 changes a month alongside the daily keepalive, fewer on the smaller machines below
  **[estimate]**. GitHub rounds each job's time up to a
  whole minute **[GitHub docs]**, so the three jobs of a merge cost at least three minutes beyond the tests.
- **Smaller machines.** In a private repository the same `ubuntu-latest` label gets a smaller machine: 2 CPUs and
  8 GB of memory instead of the 4 CPUs and 16 GB public repositories get **[GitHub docs]**. The tests take about 40
  minutes today on the larger one; on the smaller one they will take longer, perhaps close to the test job's 70-minute
  time limit (`timeout-minutes` in `.github/workflows/tests.yml`), and each run uses more of the allowance
  **[estimate]**. Watch the first few runs' durations and raise the limit if they come near it.
- **The keepalive stops with the allowance.** When the allowance is used up (and no payment method is on file), the
  daily keepalive stops running too, like every other workflow. Supabase's free tier pauses a project after about a
  week without activity (README, section 10), so a used-up allowance can end with the tracker paused until someone
  restores it in the Supabase dashboard **[expected]**.
- **Artifact storage.** Kept files from runs (the encrypted weekly backup, kept 35 days; screenshots from failed
  tests, kept 7 days) count against storage of 500 MB on Free, 1 GB on Pro and 2 GB on Team, shared with GitHub
  Packages **[GitHub docs]**. Public repositories don't use it **[expected]**.
- **Who can download artifacts.** GitHub's instructions for downloading a run's artifacts say "Read access to the
  repository is required", and its API for listing and downloading them says "Anyone with read access to the
  repository can use this endpoint" **[GitHub docs]**. A public repository gives read access to everyone, so today
  anyone signed in to GitHub can download them **[expected]**.
  That includes the encrypted backup, if the GitHub backup route (README, section 10, route B) has been switched on.
  Once private, only people with access to the repository can **[expected]**. Anything already downloaded stays
  downloaded: the passphrase is what protects those files, and it never leaves the repository's secrets and the
  owner's password manager.
- **Scheduled workflows** (keepalive, backup) keep running after the switch **[expected]**.

## Forks, clones and stars

- **Forks:** public forks are not made private. GitHub detaches them into a separate network and they stay public
  **[GitHub docs]**. To see whether any exist: the repository's main page, the **Forks** count at the top right.
- **Clones:** every copy already cloned onto someone's computer keeps everything it had **[expected]**.
- **Stars and watchers** are erased **[GitHub docs]**. GitHub also stops including the repository in its Archive
  Program **[GitHub docs]**.

## What is already public

Making a repository private does not withdraw anything that has already been public: copies made while it was
public stay wherever they are **[expected]**.

## Cloudflare copy, Supabase, and your own computer

- **The Cloudflare Worker** is deployed from the owner's computer with `npx wrangler deploy` and never reads from
  GitHub, so it carries on exactly as now **[expected]**.
- **Supabase** (the database, its sign-in and the edge functions) holds nothing from GitHub and is deployed from the
  owner's computer, so it is unaffected **[expected]**. If a Supabase GitHub integration was ever connected (Supabase
  dashboard > Project Settings > Integrations), check it still has access **[not verified; nothing in this repository
  uses one]**.
- **Your own copy:** `git pull` from a public repository works without signing in; from a private one it needs your
  GitHub sign-in on that computer (for example through Git Credential Manager or `gh auth login`) **[expected]**. Try a
  `git pull` right after the switch, before you next need to deploy the Worker.

## Integrations and security features

- **The Claude GitHub app, and other GitHub Apps:** an app's access is set by which repositories its installation
  covers, not by whether they are public. Check the organisation's (or your) **Settings > GitHub Apps > Claude >
  Configure > Repository access**: if it says "All repositories" or lists this one, it keeps working
  **[expected; not verified for this app]**. Tokens or OAuth apps that were given only public-repository access lose
  it **[expected]**.
- **Branch rules:** GitHub's plans page lists protected branches in private repositories only for Pro, Team and
  Enterprise; on a free plan, any rule such as "the Tests check must pass before merging" stops applying
  **[GitHub docs, partly: the page lists the feature by plan]**. The publishing step still refuses to publish
  anything whose tests failed (README, section 4), whatever the branch rules.
- **Security features:** code scanning and other GitHub Advanced Security features stop working unless the
  organisation has the licence for them; custom Dependabot alert rules are switched off **[GitHub docs]**. Whether any
  are switched on now: **Settings > Advanced Security** (or **Code security**) **[menu name not verified]**.

## If the owner decides to make it private: the steps, in order

1. **Find the plan** (above). On a free plan, decide what replaces the GitHub Pages copy: the Cloudflare copy
   (README, section 4a) must be set up and everyone using it before step 6, because the Pages address stops working
   at once.
2. **Take a backup to your own computer** (`npm run backup`, README section 10, route A), so nothing depends on GitHub
   at the moment of the switch.
3. **If the GitHub backup route is on:** decide whether to delete the old backup artifacts (**Actions > Encrypted
   backup >** each run **> Artifacts**, the bin icon). They are encrypted; deleting them only stops further downloads.
4. **Check the Claude app's repository access** and any other integration (above), so they keep working.
5. **Tell the team** what, if anything, changes for them (on a free plan: the Pages address goes; use the Cloudflare
   address).
6. **Switch:** the repository's **Settings**, at the bottom, **Danger Zone > Change visibility**, select private,
   confirm the repository, click **I have read and understand these effects**, then **Make this repository private**. Only an admin of the repository can; an organisation may have limited this to its owners
   **[GitHub docs]**.
7. **Check afterwards:** on a paid plan, that the site still opens and its account menu shows the version you expect
   (if not, **Actions > Tests > Run workflow** on `main` publishes it again); **Settings > Environments >
   github-pages** and the branch rules are as you left them; the Claude app still reaches the repository; `git pull`
   works on your computer; and, after a week, how many Actions minutes are used (**Billing and licensing > Usage**).

**The way back:** the same **Change visibility** button makes it public again **[GitHub docs]**. When it does, "Actions
history and logs will be visible to everyone", "the code will be visible to everyone who can visit GitHub.com" and
"anyone can fork your repository" **[GitHub docs]**: everything run and written while it was private becomes public
too. Not everything returns: stars and watchers are erased again, detached forks stay separate **[GitHub docs]**. On
a free plan, environment protection rules ignored while private come back: once the repository is public again "you
will have access to any previously configured protection rules and environment secrets" **[GitHub docs]**. The Pages
site must be published again (**Settings > Pages** set to GitHub Actions if it was cleared, then **Actions > Tests >
Run workflow** on `main`) **[expected; whether the Pages source setting survives the round trip is not verified]**.

## The decision

**Should this repository be made private, given that on a free GitHub plan the GitHub Pages copy of the tracker would
go offline at once and every test run would start counting against a monthly allowance, while nothing already public
can be taken back?**

Recommendation: **leave it public for now**, and decide again once the plan is known.

- The data is safe either way: it is in Supabase, behind its own sign-in and permissions, never in the repository.
- The one concrete exposure that going private would fix is the encrypted backup artifact. That is better handled
  directly: keep backups on your own computer (route A) and leave the GitHub backup route off, or delete its artifacts.
- If the organisation is on Team or Enterprise, going private keeps every feature used here (Pages included) and hides
  the code from now on, at the cost of the tests using a good part of the monthly allowance on smaller, slower
  machines. In that case, making it private is reasonable, following the steps above.
- On a free plan, going private means first moving everyone to the Cloudflare copy and accepting the Actions
  allowance; worth it only if hiding the code from now on matters more than that.

## Sources (GitHub documentation, read 13 and 14 December 2026)

- Setting repository visibility: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
- GitHub's plans: https://docs.github.com/en/get-started/learning-about-github/githubs-plans
- GitHub Actions billing: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- Managing environments for deployment: https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- Downloading workflow artifacts: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts
- About GitHub Pages and privately published sites: https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites
- REST API for artifacts: https://docs.github.com/en/rest/actions/artifacts
- GitHub-hosted runners (machine sizes for public and private repositories): https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- Actions runner pricing (rounding to whole minutes): https://docs.github.com/en/billing/reference/actions-runner-pricing
- Deployment environments (deployment branches by plan): https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
