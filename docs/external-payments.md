# itrePredict payments in Project Owl

The API records SGD ledger entries. It does not move funds. Both operations require an active Owl membership for the configured bot in the target group. A single integration key works across all groups with that bot. Only add the bot to groups that authorize this app to adjust member balances, including balances of removed members.

## Configuration

Apply migration 0010 after 0009. Use an existing dedicated Owl account for the bot. Set these secrets on the backends before enabling the caller.

| Backend | Variable | Value |
| --- | --- | --- |
| itrePredict | OWL_API_KEY | 32 cryptographically random bytes encoded as 64 hex characters |
| Owl | OWL_ITREPREDICT_KEY_SHA256 | Hex SHA-256 digest of the exact API key string, without a newline |
| Owl | OWL_ITREPREDICT_BOT_USER_ID | Bot's internal Owl user ID |

Send the raw key only in the HTTPS Authorization header as `Bearer <key>`. Missing configuration disables the integration. To revoke access across all groups, remove the digest and redeploy Owl. Removing the bot from one group disables both operations there until restoration. Keep the same bot ID for old reversals.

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
