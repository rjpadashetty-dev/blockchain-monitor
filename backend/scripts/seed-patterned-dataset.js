const fs = require('fs');
const path = require('path');

if (process.argv.includes('--neon')) {
  throw new Error('Direct hosted-database writes are disabled. Deploy the seed and use the authenticated admin reseed endpoint instead.');
}

const file = path.join(__dirname, '..', 'db.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const regularUsers = data.users.filter(user => user.role === 'user');
const activeUsers = regularUsers.filter(user => user.status === 'active' && !user.transferBlocked);

if (regularUsers.length < 10 || activeUsers.length < 10) {
  throw new Error('The seed requires at least 10 regular users who can make transfers.');
}

const now = new Date();
const activeIndexById = Object.fromEntries(activeUsers.map((user, index) => [user.id, index]));
const scenarios = {
  safeAmounts: [500, 750, 1000, 1200, 600, 850, 1100, 650, 900, 1300],
  safeRecipientOffset: 5,
  flaggedAmount: 10000,
  flaggedRecipientOffset: 7
};

regularUsers.forEach((user, index) => {
  user.balance = 75000 + index * 5000;
  user.transferLimits = { daily: 25000, monthly: 100000 };
});

let sequence = 1;
const transactions = [];
const alerts = [];

function isoDate(date, hour, minute = 0, second = 0) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCHours(hour, minute, second, 0);
  return value.toISOString();
}

function userIndexInActiveList(user, fallbackIndex) {
  return activeIndexById[user.id] === undefined ? fallbackIndex % activeUsers.length : activeIndexById[user.id];
}

function recipientAtOffset(sender, offset, fallbackIndex) {
  const senderIndex = userIndexInActiveList(sender, fallbackIndex);
  return activeUsers[(senderIndex + offset) % activeUsers.length];
}

function addTransaction({ from, to, amount, timestamp, suspicious = false, score = 0, reasons = [], note = '' }) {
  const id = `demo-tx-${String(sequence++).padStart(4, '0')}`;
  const fee = Number((amount * 0.001).toFixed(4));
  const transaction = {
    id,
    txHash: `internal-${id}`,
    fromUserId: from.id,
    toUserId: to.id,
    fromAddress: from.walletAddress || '',
    toAddress: to.walletAddress || '',
    amount,
    fee,
    status: suspicious ? 'flagged' : 'confirmed',
    blockNumber: null,
    timestamp,
    note,
    suspicionScore: score,
    suspicious,
    suspicionReasons: reasons,
    severity: suspicious ? 'high' : score >= 0.3 ? 'medium' : 'low',
    transactionType: 'transfer',
    chain: 'internal'
  };
  transactions.push(transaction);

  if (suspicious) {
    alerts.push({
      id: `demo-alert-${String(alerts.length + 1).padStart(3, '0')}`,
      type: 'suspicious_transaction',
      severity: transaction.severity,
      transactionId: id,
      userId: from.id,
      message: `Synthetic historical alert: ${reasons.join(', ')}`,
      timestamp,
      resolved: false,
      resolvedBy: null,
      resolvedAt: null
    });
  }
}

const olderSchedule = [
  ['2026-05-01', 10], ['2026-05-16', 14],
  ['2026-06-01', 11], ['2026-06-16', 15],
  ['2026-07-01', 9], ['2026-07-16', 16],
  ['2026-08-01', 12], ['2026-08-16', 13],
  ['2026-09-01', 10], ['2026-09-16', 15],
  ['2026-10-01', 11], ['2026-10-16', 14],
  ['2026-11-01', 9]
];

regularUsers.forEach((sender, userIndex) => {
  olderSchedule.forEach(([date, hour], recordIndex) => {
    const recipientOffset = 1 + ((userIndex + recordIndex) % 3);
    const recipient = recipientAtOffset(sender, recipientOffset, userIndex);
    const amount = 450 + ((userIndex * 127 + recordIndex * 193) % 950);
    addTransaction({
      from: sender,
      to: recipient,
      amount,
      timestamp: isoDate(date, hour + (userIndex % 2), (userIndex * 7 + recordIndex * 11) % 60),
      note: 'Synthetic routine transfer'
    });
  });
});

const baselineAmounts = [700, 900, 1100, 1300];
const baselineDaysAgo = [24, 16, 8, 0];
regularUsers.forEach((sender, userIndex) => {
  baselineAmounts.forEach((amount, recordIndex) => {
    let timestamp;
    if (recordIndex === baselineDaysAgo.length - 1) {
      timestamp = new Date(now.getTime() - userIndex * 60 * 1000).toISOString();
    } else {
      const date = new Date(now);
      date.setUTCDate(date.getUTCDate() - baselineDaysAgo[recordIndex]);
      date.setUTCHours(11 + (userIndex % 5), (userIndex * 9 + recordIndex * 13) % 60, 0, 0);
      timestamp = date.toISOString();
    }

    addTransaction({
      from: sender,
      to: recipientAtOffset(sender, recordIndex + 1, userIndex),
      amount,
      timestamp,
      note: 'Synthetic regular activity'
    });
  });
});

const historicalReasons = [
  'Extremely large amount (>$20,000)',
  'Unusual transaction hour',
  'Amount exceeds sender baseline',
  'New/unfamiliar recipient',
  'Suspicious round number amount'
];

activeUsers.slice(0, 10).forEach((sender, index) => {
  const date = `2026-09-${String(5 + index).padStart(2, '0')}`;
  addTransaction({
    from: sender,
    to: recipientAtOffset(sender, 6, index),
    amount: 20000,
    timestamp: isoDate(date, 2 + (index % 3), 15 + index),
    suspicious: true,
    score: 0.76,
    reasons: historicalReasons,
    note: 'Synthetic historical high-risk example'
  });
});

data.transactions = transactions.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
data.alerts = alerts;
data.helpRequests = data.helpRequests || [];
data.systemLogs = data.systemLogs || [];

fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

const start = transactions.reduce((earliest, tx) => tx.timestamp < earliest ? tx.timestamp : earliest, transactions[0].timestamp);
const end = transactions.reduce((latest, tx) => tx.timestamp > latest ? tx.timestamp : latest, transactions[0].timestamp);
const localEndDate = new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);

console.log(`Created ${transactions.length} synthetic transactions for ${regularUsers.length} user accounts.`);
console.log(`Date range: ${start} through ${end} (local demo date: ${localEndDate}).`);
console.log(`Flagged historical examples: ${alerts.length}; historical safe records: ${transactions.length - alerts.length}.`);
console.log('Live demo cases: 10 safe and 10 flag-generating transfers; use the current user accounts and keep blockchain mode read-only.');
console.log(`Flagged live-demo amount: ${scenarios.flaggedAmount}; safe amounts: ${scenarios.safeAmounts.join(', ')}.`);
