# External payments in Project Owl

Each app uses one backend credential across all groups with its dedicated bot. The API records SGD ledger entries and does not move funds. Adding a bot to a group authorizes the app to adjust balances for active and removed members. Both submission and reversal require an active bot membership.

## Configuration

Apply migration 0010 once. Set one server-side variable on Owl, `OWL_PAYMENT_APPS`, containing a JSON array. Choose a stable, unique bot ID for each app and use the SHA-256 digest generated below.

```json
[
  {"appId":"itrePredict","botUserId":"bot-itrepredict","apiKeyHash":"<64 hex characters>"},
  {"appId":"itreDota","botUserId":"bot-itredota","apiKeyHash":"<another 64 hex characters>"}
]
```

### Add a new app

1. Choose a unique bot ID such as `bot-itrepredict`. Owl creates its account automatically the first time an admin adds it.
2. Run `node scripts/new-payment-app.mjs itrePredict bot-itrepredict` in a private terminal with your app ID and chosen bot ID. The script prints a new secret and a JSON object. It does not change either deployment.
3. Store the generated `OWL_API_KEY` in the calling app's backend secrets. Send it via HTTPS as `Authorization: Bearer <key>`. Owl identifies the app and bot from the key.
4. Append the generated object to the existing `OWL_PAYMENT_APPS` array, keeping the other entries, and redeploy Owl.
5. As the group creator, open **Group → Settings → Payment bots** and select **Add bot** next to the app. Confirm the group and permissions. Repeat for each intended group. No manual database insert is needed.

To disable the bot in one group, remove it under **Group members**. To re-enable it, choose **Restore bot** in **Payment bots**. Owl reuses its account and membership. A pre-existing account must be a dedicated bot with an `@bots.invalid` address and no login identity.

App IDs are case-sensitive and must stay stable for retries and reversals. Keep the same bot ID when rotating a key. Replace only the hash on Owl and the corresponding raw secret on the caller. Duplicate IDs, bot IDs, hashes or invalid configuration disable authentication for all payment apps. Remove an entry to revoke one app. Use `[]` to disable all apps.

### Migrate itrePredict without changing its key

Use `itrePredict` as the app ID. Copy the existing `OWL_ITREPREDICT_BOT_USER_ID` value into `botUserId` and `OWL_ITREPREDICT_KEY_SHA256` into `apiKeyHash`. The legacy variables are used only when `OWL_PAYMENT_APPS` is absent. Remove them after migration to prevent accidentally re-enabling the old credential.

## Check active membership

From the integrating backend, call
`GET /projectowl/api/external/v1/groups/{groupId}/membership?telegramUserId=123456`
with `Authorization: Bearer <OWL_API_KEY>`. Use the Owl group ID and the signed-in user's
verified Telegram ID. Keep the key on the server. The key determines which bot must be active.

- **200** returns `{"success":true,"data":{"isMember":true}}` for an active member. Removed, absent
  and unknown users return the same shape with `false`.
- **400** indicates an invalid group ID or a missing, repeated or invalid Telegram user ID.
- **401** indicates missing or invalid integration credentials.
- **403** indicates the bot has no active membership, including an unknown group.

Only allow the action on a successful response with `data.isMember === true`. Check again
when the user submits an action. The response is a snapshot and must not be cached.
This endpoint does not change the batch API's handling of removed members.

## Submit

POST `/projectowl/api/external/v1/transactions/batch` with Content-Type application/json. Omit /projectowl on a deployment with no base path.

```json
{
  "groupId": "group-123",
  "batchId": "resolution-172",
  "description": "Prediction result",
  "transactions": [
    {"referenceId":"172-a","telegramUserId":"123","type":"CREDIT_USER","amountCents":1250},
    {"referenceId":"172-b","telegramUserId":"456","type":"DEBIT_USER","amountCents":1250}
  ]
}
```

CREDIT_USER raises the member's net Owl balance. DEBIT_USER lowers it. The bot receives the opposite ledger entry on every row. The totals must match exactly in integer cents. Send 2 to 500 transactions, each 1 to 100,000,000 cents. Telegram IDs must be decimal strings. The member must have an existing membership in this group. Removed members stay removed.

Batch and reference IDs are unique across the app's groups and remain reserved after reversal. Use 1 to 128 characters from letters, digits, underscore, hyphen, dot and colon, starting with a letter, digit, hyphen or underscore. Repeated requests must preserve the transaction order and payload. A retry returns the original transaction IDs and current batch status. Match by referenceId, independent of response order.

## Reverse

POST `/projectowl/api/external/v1/transactions/batches/resolution-172/reverse` with the same authorization. No request body is required. Owl resolves the group from the stored batch, checks the active bot and atomically marks all original rows deleted. A second reversal is a no-op. Replaying the original submission cannot resurrect payments. For a correction, submit a new balanced batch with fresh IDs after reversal.

Both operations return HTTP 200 with success and data containing batchId, groupId, status (COMPLETED or REVERSED), reversedAt and an array of transactions containing referenceId and transactionId. Errors return success false and an errors array. HTTP 400 indicates invalid input, 401 invalid credentials, 403 inactive or missing bot, 404 unknown batch, 409 conflicting IDs or incomplete history, and 422 invalid membership or balance. Retry timeouts and server failures with the same IDs.

Individual payments cannot be edited or deleted manually. Groups with external batch history cannot be deleted, including after reversal. Existing settlements and ordinary payments are untouched.
