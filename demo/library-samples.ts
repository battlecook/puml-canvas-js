/** Diagrams with icon libraries, fetched through `loadIncludes`. */
const uml = (...lines: string[]): string => ['@startuml', ...lines, '@enduml'].join('\n');

export const SAMPLES_LIBRARY_LIST: ReadonlyArray<{ readonly title: string; readonly source: string }> = [
  { title: 'AWS', source: uml(
    '!include <awslib/AWSCommon>', '!include <awslib/Compute/Lambda>', '!include <awslib/Database/DynamoDB>', '!include <awslib/Storage/SimpleStorageService>',
    'left to right direction', 'SimpleStorageService(files, "Uploads", "bucket")', 'Lambda(worker, "Worker", "node", "Reads the files")', 'DynamoDB(table, "Results", "on demand")',
    'files --> worker : event', 'worker --> table : writes') },
  { title: 'Azure', source: uml(
    '!include <azure/AzureCommon>', '!include <azure/Analytics/AzureEventHub>', '!include <azure/Compute/AzureFunction>',
    'AzureEventHub(hub, "Events", "Standard")', 'AzureFunction(fn, "Process", "C#")', 'hub --> fn') },
  { title: 'Font Awesome', source: uml(
    '!include <tupadr3/common>', '!include <tupadr3/font-awesome/server>', '!include <tupadr3/font-awesome/database>',
    'FA_SERVER(web,Web) #White', 'FA_DATABASE(db,DB,database,white) #RoyalBlue', 'web --> db') },
  { title: 'Logos', source: uml(
    '!include <logos/docker>', '!include <logos/kafka>', 'rectangle "<$docker>\\nDocker" as d', 'rectangle "<$kafka>" as k', 'd -> k') },
  { title: 'Kubernetes', source: uml(
    '!include <kubernetes/k8s-sprites-unlabeled-25pct>', 'component "<$pod>\\nmy-pod" as p', 'component "<$svc>\\nsvc" as s', 's --> p') },
];
