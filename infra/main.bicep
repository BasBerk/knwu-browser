@description('Azure region. Static Web Apps supports a limited list, West Europe included.')
param location string = resourceGroup().location
@description('GitHub repository as owner@ownerId/name@repoId, the form GitHub puts in its tokens. Only its main branch can write data.')
param githubRepo string
param appName string = 'knwu-browser'

var suffix = uniqueString(resourceGroup().id)
var blobDataContributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'knwu${suffix}'
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: true // needed to sign the read-only SAS of the API
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }

  resource blobs 'blobServices' = {
    name: 'default'
    // No soft delete or versioning: a removed rider has to be gone.
    properties: {
      deleteRetentionPolicy: { enabled: false }
      containerDeleteRetentionPolicy: { enabled: false }
    }
    resource raw 'containers' = { name: 'raw' }
    resource public 'containers' = { name: 'public' }
  }
}

resource publisher 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${appName}-github'
  location: location

  resource github 'federatedIdentityCredentials' = {
    name: 'github-main'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${githubRepo}:ref:refs/heads/main'
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

resource canWrite 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, publisher.id, blobDataContributor)
  properties: {
    roleDefinitionId: blobDataContributor
    principalId: publisher.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: appName
  location: location
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

output storageAccount string = storage.name
output clientId string = publisher.properties.clientId
output tenantId string = publisher.properties.tenantId
output siteName string = site.name
output siteUrl string = 'https://${site.properties.defaultHostname}'
