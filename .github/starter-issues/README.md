# Starter issues

23 issues to open when the repository is public, so that newcomers have somewhere to start. Each file has the title and labels at the top and the text below.

Create the labels once, then the issues, from the repository folder with the GitHub CLI (Git Bash or a Unix shell):

```bash
for label in "good first issue" "help wanted" enhancement accessibility testing documentation; do
  gh label create "$label" --force
done
for file in .github/starter-issues/[0-9]*.md; do
  title=$(sed -n 's/^title: "\(.*\)"$/\1/p' "$file")
  labels=$(sed -n 's/^labels: \[\(.*\)\]$/\1/p' "$file" | tr -d '"' | sed 's/, /,/g')
  sed '1,/^---$/d' "$file" | gh issue create --title "$title" --label "$labels" --body-file -
done
```

Run it once. Running it again creates the issues a second time.
