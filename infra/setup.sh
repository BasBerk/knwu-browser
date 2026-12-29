#!/usr/bin/env bash
# One-time setup, safe to run again. Needs az (signed in) and gh (signed in).
#   infra/setup.sh             create everything
#   infra/setup.sh renew-sas   only renew the API's read access, at least once a year
set -euo pipefail
cd "$(dirname "$0")/.."

GROUP=${GROUP:-rg-knwu-browser}
LOCATION=${LOCATION:-westeurope}
REPO=${REPO:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}

if [[ ${1:-} != renew-sas ]]; then
  echo "Subscription: $(az account show --query name -o tsv)"
  echo "Creates resource group $GROUP in $LOCATION and sets secrets on $REPO."
  read -rp "Continue? [y/N] " answer
  [[ $answer == [yY] ]] || exit 1
  # GitHub identifies a repository by name and permanent id in the tokens it gives to workflows.
  REPO_ID=$(gh api "repos/$REPO" -q '"\(.owner.login)@\(.owner.id)/\(.name)@\(.id)"')
  az group create -n "$GROUP" -l "$LOCATION" -o none
  az deployment group create -g "$GROUP" -n main -f infra/main.bicep -p githubRepo="$REPO_ID" -o none
fi

out() { az deployment group show -g "$GROUP" -n main --query "properties.outputs.$1.value" -o tsv; }
STORAGE=$(out storageAccount)
SITE=$(out siteName)

# The SAS hangs on a stored access policy: deleting the policy revokes it at once.
AZURE_STORAGE_KEY=$(az storage account keys list -g "$GROUP" -n "$STORAGE" --query '[0].value' -o tsv)
export AZURE_STORAGE_KEY AZURE_STORAGE_ACCOUNT=$STORAGE
EXPIRY=$(date -u -d '+1 year' +%Y-%m-%dT%H:%MZ)
# For a missing policy, show may succeed with empty output, so look at the output.
if [[ -n $(az storage container policy show -c public -n api-read -o tsv 2>/dev/null || true) ]]; then action=update; else action=create; fi
az storage container policy "$action" -c public -n api-read --permissions r --expiry "$EXPIRY" -o none
SAS=$(az storage container generate-sas -n public --policy-name api-read --https-only -o tsv)
az staticwebapp appsettings set -g "$GROUP" -n "$SITE" \
  --setting-names "DATA_SAS_URL=https://$STORAGE.blob.core.windows.net/public?$SAS" -o none
echo "API read access is valid until $EXPIRY"
[[ ${1:-} == renew-sas ]] && exit 0

gh variable set AZURE_CLIENT_ID -R "$REPO" -b "$(out clientId)"
gh variable set AZURE_TENANT_ID -R "$REPO" -b "$(out tenantId)"
gh variable set STORAGE_ACCOUNT -R "$REPO" -b "$STORAGE"
az staticwebapp secrets list -g "$GROUP" -n "$SITE" --query properties.apiKey -o tsv \
  | gh secret set AZURE_STATIC_WEB_APPS_API_TOKEN -R "$REPO"
echo "Ready: $(out siteUrl)"
echo "Next: push main, then start the import with: gh workflow run import.yml"
