#!/bin/bash
# backup.sh : snapshot of every worktree (commits + uncommitted + untracked) as patches pushed on mandeng
R=/home/user/ubuntu-sandbox; OUT=/tmp/ip/bk; mkdir -p $OUT
cd $R || exit 1
git fetch -q origin mandeng || exit 1
for pair in moteur:$R partie4:/home/user/wt-partie4 strongswan:/home/user/wt-swan livre:/home/user/wt-livre; do
  n=${pair%%:*}; d=${pair#*:}; [ -d $d ] || continue
  idx=/tmp/ip/idx.$n; rm -f $idx
  ( cd $d; export GIT_INDEX_FILE=$idx; git read-tree HEAD
    git add -A -- . ':!node_modules' ':!*_scratch_*' ':!debug-output' ':!playwright.local-*' ':!.claude' 2>/dev/null
    t=$(git write-tree); b=$(git merge-base HEAD origin/mandeng)
    git diff --binary $b $t -- . ':!sauvegarde' > $OUT/$n.patch; echo "$n base $b" > $OUT/$n.base )
done
export GIT_INDEX_FILE=/tmp/ip/idx.push; rm -f $GIT_INDEX_FILE
for try in 1 2 3 4; do
  tip=$(git rev-parse origin/mandeng); git read-tree $tip
  git rm -rfq --cached --ignore-unmatch sauvegarde
  { echo "Sauvegarde automatique du chantier IPsec en cours. A supprimer quand le chantier est fusionne."; echo "Reprise : git checkout <base> ; git apply --binary sauvegarde/<nom>.patch"; echo; cat $OUT/*.base; } > $OUT/LISEZMOI.txt
  cat /tmp/ip/plan*.md > $OUT/plan.md; cp /tmp/ip/usage.py /tmp/ip/observer.py /tmp/ip/backup.sh $OUT/; for f in usage.py observer.py backup.sh plan.md LISEZMOI.txt moteur.patch partie4.patch strongswan.patch livre.patch; do
    [ -s $OUT/$f ] || continue
    h=$(git hash-object -w --no-filters $OUT/$f); git update-index --add --cacheinfo 100644,$h,sauvegarde/$f
  done
  t=$(git write-tree)
  [ "$t" = "$(git rev-parse $tip^{tree})" ] && { echo "$(date +%T) rien de neuf"; exit 0; }
  c=$(printf 'sauvegarde : etat en cours du chantier IPsec\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01TnzDfJKduQwPf9QooLzNh5\n' | git commit-tree $t -p $tip)
  git push -q origin $c:refs/heads/mandeng && { echo "$(date +%T) pousse $c"; ls -la $OUT/*.patch | awk '{print $5,$9}'; exit 0; }
  sleep 3; git fetch -q origin mandeng
done
echo "$(date +%T) ECHEC"; exit 1
