// FXR: one n8n environment (dev, staging, ...) in its own resource group.
//
// It has the same shape as production: a main app, a worker, Postgres and Redis. Only the
// container registry is shared. Deploy it with deploy.sh, which supplies the secrets.

@description('Short environment name. Used in every resource name.')
@allowed(['dev', 'staging'])
param environmentName string

@description('Region for the container apps.')
param location string = resourceGroup().location

@description('Region for Postgres. Production keeps its database in canadacentral.')
param postgresLocation string = 'canadacentral'

@description('Image tag in the shared registry, for example fxr-0bc969a5a7f7.')
param imageTag string

param registryName string = 'fxrn8nacr'
param registryResourceGroup string = 'n8n-rg'

@description('Run executions on a worker through Redis, as production does. Set false for a single container.')
param queueMode bool = true

@description('Backend modules to enable. The image must contain every module in this list.')
param enabledModules string

@description('Object id of the identity that GitHub Actions deploys with.')
param deployPrincipalId string

param postgresSku string = 'Standard_B1ms'
param postgresVersion string = '18'

@secure()
param postgresPassword string
@secure()
param encryptionKey string
@secure()
param redisPassword string

@description('Code a person must enter to create an account through fxr-signup. Empty leaves sign-up off.')
@secure()
param signupCode string = ''

@description('Comma-separated email domains that can sign up through fxr-signup. Empty allows any.')
param signupAllowedDomains string = ''

var prefix = 'n8n-${environmentName}'
var appName = '${prefix}-app'
var workerName = '${prefix}-worker'
var redisName = '${prefix}-redis'
var postgresName = 'fxr-n8n-${environmentName}-pg'
var postgresUser = 'n8nadmin'
var databaseName = 'n8n'
var registryServer = '${registryName}.azurecr.io'
var image = '${registryServer}/n8n:${imageTag}'
var publicUrl = 'https://${appName}.${environment.properties.defaultDomain}'
var tags = {
  app: 'n8n'
  owner: 'fxr'
  environment: environmentName
}

var containerAppsContributorRoleId = '358470bc-b998-42bd-ab17-a7e34c199c0f'
var managedIdentityOperatorRoleId = 'f1a07417-d97a-45cb-824c-7a7467783830'

// ---------------------------------------------------------------------------------------
// Identity and access
// ---------------------------------------------------------------------------------------

// The apps pull their image with this identity, so no registry password is stored here.
resource appIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${prefix}-app'
  location: location
  tags: tags
}

module acrPull 'acr-pull.bicep' = {
  name: 'acr-pull-${environmentName}'
  scope: resourceGroup(registryResourceGroup)
  params: {
    registryName: registryName
    principalId: appIdentity.properties.principalId
  }
}

// GitHub Actions updates the apps in this resource group only.
resource deployCanUpdateApps 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, deployPrincipalId, containerAppsContributorRoleId)
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', containerAppsContributorRoleId)
    principalId: deployPrincipalId
    principalType: 'ServicePrincipal'
  }
}

// An update of an app that has an identity needs the right to assign that identity.
resource deployCanAssignIdentity 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(appIdentity.id, deployPrincipalId, managedIdentityOperatorRoleId)
  scope: appIdentity
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', managedIdentityOperatorRoleId)
    principalId: deployPrincipalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------------------
// Container Apps environment
// ---------------------------------------------------------------------------------------

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${prefix}-env'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
    workloadProfiles: [
      { name: 'Consumption', workloadProfileType: 'Consumption' }
    ]
  }
}

// ---------------------------------------------------------------------------------------
// Postgres
// ---------------------------------------------------------------------------------------

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' = {
  name: postgresName
  location: postgresLocation
  tags: tags
  sku: {
    name: postgresSku
    tier: 'Burstable'
  }
  properties: {
    version: postgresVersion
    administratorLogin: postgresUser
    administratorLoginPassword: postgresPassword
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
    network: { publicNetworkAccess: 'Enabled' }
    authConfig: { passwordAuth: 'Enabled', activeDirectoryAuth: 'Disabled' }
  }
}

// Same rule as production: only addresses inside Azure can connect.
resource postgresAllowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2025-08-01' = {
  parent: postgres
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2025-08-01' = {
  parent: postgres
  name: databaseName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

// ---------------------------------------------------------------------------------------
// Redis: a container inside the environment. The queue holds no lasting data, so it has
// no volume. Internal TCP ingress: only apps in this environment can reach it.
// ---------------------------------------------------------------------------------------

resource redis 'Microsoft.App/containerApps@2024-03-01' = if (queueMode) {
  name: redisName
  location: location
  tags: tags
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: false
        transport: 'tcp'
        targetPort: 6379
        exposedPort: 6379
      }
      secrets: [
        { name: 'redis-password', value: redisPassword }
      ]
    }
    template: {
      containers: [
        {
          name: 'redis'
          image: 'docker.io/library/redis:7.4-alpine'
          command: ['/bin/sh', '-c']
          args: ['exec redis-server --save "" --appendonly no --requirepass "$REDIS_PASSWORD"']
          env: [
            { name: 'REDIS_PASSWORD', secretRef: 'redis-password' }
          ]
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
}

// ---------------------------------------------------------------------------------------
// n8n
// ---------------------------------------------------------------------------------------

var registries = [
  { server: registryServer, identity: appIdentity.id }
]

var appSecrets = concat(
  [
    { name: 'pg-password', value: postgresPassword }
    { name: 'n8n-encryption-key', value: encryptionKey }
  ],
  queueMode ? [{ name: 'redis-password', value: redisPassword }] : [],
  empty(signupCode) ? [] : [{ name: 'fxr-signup-code', value: signupCode }]
)

var sharedEnv = concat(
  [
    { name: 'DB_TYPE', value: 'postgresdb' }
    { name: 'DB_POSTGRESDB_HOST', value: postgres.properties.fullyQualifiedDomainName }
    { name: 'DB_POSTGRESDB_PORT', value: '5432' }
    { name: 'DB_POSTGRESDB_DATABASE', value: databaseName }
    { name: 'DB_POSTGRESDB_USER', value: postgresUser }
    { name: 'DB_POSTGRESDB_PASSWORD', secretRef: 'pg-password' }
    { name: 'DB_POSTGRESDB_SSL_ENABLED', value: 'true' }
    { name: 'DB_POSTGRESDB_SSL_REJECT_UNAUTHORIZED', value: 'false' }
    { name: 'N8N_ENCRYPTION_KEY', secretRef: 'n8n-encryption-key' }
    { name: 'N8N_ENABLED_MODULES', value: enabledModules }
    { name: 'N8N_CUSTOM_EXTENSIONS', value: '/usr/local/lib/node_modules/n8n/fxr-nodes' }
    { name: 'N8N_EDITOR_BASE_URL', value: publicUrl }
    { name: 'WEBHOOK_URL', value: publicUrl }
  ],
  queueMode
    ? [
        { name: 'EXECUTIONS_MODE', value: 'queue' }
        { name: 'QUEUE_BULL_REDIS_HOST', value: redisName }
        { name: 'QUEUE_BULL_REDIS_PORT', value: '6379' }
        { name: 'QUEUE_BULL_REDIS_PASSWORD', secretRef: 'redis-password' }
        { name: 'QUEUE_BULL_PREFIX', value: '{n8n}' }
        { name: 'OFFLOAD_MANUAL_EXECUTIONS_TO_WORKERS', value: 'true' }
      ]
    : [],
  empty(signupCode)
    ? []
    : [
        { name: 'FXR_SIGNUP_CODE', secretRef: 'fxr-signup-code' }
        { name: 'FXR_SIGNUP_ALLOWED_DOMAINS', value: signupAllowedDomains }
      ]
)

// n8n serves these on port 5678 in the main app, and in the worker when
// QUEUE_HEALTH_CHECK_ACTIVE is true.
//   /healthz            the process is up
//   /healthz/readiness  the database is connected and migrated (the worker also checks Redis)
var probes = [
  {
    // Up to 10 minutes to start, because the main app migrates the database first.
    type: 'Startup'
    httpGet: { path: '/healthz', port: 5678 }
    periodSeconds: 10
    timeoutSeconds: 5
    failureThreshold: 60
  }
  {
    type: 'Liveness'
    httpGet: { path: '/healthz', port: 5678 }
    periodSeconds: 30
    timeoutSeconds: 5
    failureThreshold: 3
  }
  {
    type: 'Readiness'
    httpGet: { path: '/healthz/readiness', port: 5678 }
    periodSeconds: 10
    timeoutSeconds: 5
    failureThreshold: 3
  }
]

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${appIdentity.id}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 5678
        transport: 'http'
        allowInsecure: false
      }
      registries: registries
      secrets: appSecrets
    }
    template: {
      containers: [
        {
          name: appName
          image: image
          env: concat(
            [
              { name: 'N8N_HOST', value: '0.0.0.0' }
              { name: 'N8N_PORT', value: '5678' }
            ],
            sharedEnv
          )
          resources: { cpu: json('1.0'), memory: '2Gi' }
          probes: probes
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [acrPull, database, postgresAllowAzure, redis]
}

// One replica, no scale rule. Production scales the worker 1 to 3 on queue depth.
resource worker 'Microsoft.App/containerApps@2024-03-01' = if (queueMode) {
  name: workerName
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${appIdentity.id}': {} }
  }
  properties: {
    environmentId: environment.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: appSecrets
    }
    template: {
      containers: [
        {
          name: workerName
          image: image
          command: ['n8n']
          args: ['worker']
          env: concat(sharedEnv, [
            { name: 'QUEUE_HEALTH_CHECK_ACTIVE', value: 'true' }
            { name: 'N8N_CONCURRENCY_PRODUCTION_LIMIT', value: '10' }
            { name: 'N8N_LOG_LEVEL', value: 'info' }
          ])
          resources: { cpu: json('1.0'), memory: '2Gi' }
          probes: probes
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  // The main app runs the database migrations, so it starts first.
  dependsOn: [app]
}

output resourceGroupName string = resourceGroup().name
output appName string = app.name
output workerName string = queueMode ? workerName : ''
output publicUrl string = publicUrl
