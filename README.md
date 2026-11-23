# rc-backup

Backup of every file referenced by the Regeneration Credit v1 contracts on the Sintrop mainnet: proof photos of every user, area photos of regenerators, inspection photos and reports, researches, contributions and development reports.

The files live on IPFS and the contracts store only their hashes. This repository keeps a copy of each one, so the records can be recovered even if no IPFS node holds them anymore.

## Contents

| Folder | Files | Contract and field |
| --- | --- | --- |
| `photos/` | proof photos, supporter profile photos, regenerator area photos | `proofPhoto`, `profilePhoto`, `RegeneratorRules.areaPhoto` |
| `inspections/` | inspection photos and justification reports | `InspectionRules.getInspection`: `proofPhotos`, `justificationReport` |
| `researches/` | researches | `ResearcherRules.getResearch`: `file` |
| `contributions/` | contributions | `ContributorRules.getContribution`: `report` |
| `reports/` | development reports | `DeveloperRules.getReport`: `report` |

Each file is named `<hash>.<extension>`, where `<hash>` is exactly the value recorded on-chain. A file referenced from more than one place is saved in each folder.

`index.json` lists every hash found on-chain, with the records that point to it (user, inspection or resource), its size, its SHA-256 and whether it is available here. It also records the block in which the contracts were read.

## Missing files

Read at block 3,923,546: 257 hashes, 244 files saved, all matching their hashes. These 12 files were not found on the Sintrop node nor on public gateways, and are marked `available: false` in `index.json`:

| Record | Field | Hash |
| --- | --- | --- |
| Inspection 67 | `proofPhotos` | `QmaY95rwUscTpU9GLg9YRYpc7bPsWQ98kEiXhy79mnLLUz` |
| Inspection 67 | `justificationReport` | `Qme1E8bXkWDrJudU6ZQ9TAY1QbsM6DBrgdAHve3G2urbFP` |
| Inspection 68 | `proofPhotos` | `QmVGrGcrTndGVksKXTAhwUbBR1gdJtzTMnx9WX5UkjE9Av` |
| Inspection 68 | `justificationReport` | `QmPWeww9op6CU9JT39zvRCs2GyZqPvbY1jvnzAHGD79RKc` |
| Inspection 74 | `proofPhotos` | `QmcTQcSTyUGHzKMj9UrkgVwtXqnedZK2bgu1L5omw4a2zo` |
| Inspection 74 | `justificationReport` | `QmYdui6U3ZvZJsAvCc5qAUHw2nESb26FaKBZN8TFcDBeff` |
| Inspection 86 | `proofPhotos` | `QmUJeao22KzNqesAgCEmYLgRAz2YvknqBysxavyXiwQLyg` |
| Inspection 86 | `justificationReport` | `QmWNJxMPJmFFAQU8rH15ZZxz8nWh9k8ZKQEQg9SSrPWJZz` |
| Inspector 23 | `proofPhoto` | `QmQuLk5zA4xNMgTcLWHKbQpWjHhfVfPghxZNVyZex7hPB4` |
| Inspector 32 | `proofPhoto` | `QmWzW3xGokBck7G5idaici91NhdvGbshRQVwMsdnx1FrkV` |
| Regenerator 30 | `proofPhoto` | `QmdLyfZsmxzSMxjYqSU3NCUHYsvWetaay6FKz4uW1V8mxC` |
| Regenerator 39 | `proofPhoto` | `QmePy7DpjPeTosaX43EKwbWtfhpVQGpDjH77VR4zuTDBmw` |

Supporter 4 has `noPhoto` as profile photo, which is not a file. If one of these files is found with its author, its hash shows whether it is the original: save it in the right folder and run the backup again.

## Checking a file

Each file was checked against its hash: `matchesHash: true` in `index.json` means the content is exactly the one recorded on-chain. Anyone can check it again with IPFS, using the default settings of `ipfs add`:

```bash
ipfs add --only-hash --cid-version 0 photos/<hash>.jpg
```

The output must be the same `<hash>`. To make a file available on IPFS again:

```bash
ipfs add --cid-version 0 inspections/<hash>.pdf
```

## Updating

```bash
npm install
npm run backup
```

The script reads the contracts one call at a time from `https://rpc.sintrop.com` and downloads the files from `https://ipfs.sintrop.com`. Options: `--rpc <url>`, `--gateway <url>` and `--cache <folder>` (a folder of files already downloaded, named by hash).

Only the current state of the contracts is read. A photo replaced by its user (`updateAreaPhoto`, `updateProfilePhoto`) is no longer referenced and is not part of the backup.
