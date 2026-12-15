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
const istOffsetMinutes = 330;
const localNow = new Date(now.getTime() + istOffsetMinutes * 60 * 1000);
const localToday = localNow.toISOString().slice(0, 10);
const startDate = new Date(Date.UTC(2026, 4, 1));
const endDate = new Date(`${localToday}T00:00:00.000Z`);

if (endDate < startDate) {
  throw new Error('The system date is earlier than the requested 1 May 2026 start date.');
}

let randomState = 0x5eed1234;
function random() {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 0x100000000;
}

function randomInt(min, max) {
  return min + Math.floor(random() * (max - min + 1));
}

function poisson(lambda) {
  const limit = Math.exp(-lambda);
  let product = 1;
  let count = 0;
  do {
    count += 1;
    product *= random();
  } while (product > limit);
  return count - 1;
}

function choose(items) {
  return items[Math.floor(random() * items.length)];
}

function shuffled(items) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

const demoPairs = [
  { sender: 'rajesh', safeTo: 'neha', safeAmount: 850, flaggedTo: 'ananya', flaggedAmount: 22600 },
  { sender: 'sharanagouda', safeTo: 'rohit', safeAmount: 1120, flaggedTo: 'vikram', flaggedAmount: 28600 },
  { sender: 'sainath', safeTo: 'ananya', safeAmount: 1450, flaggedTo: 'kavya', flaggedAmount: 33750 },
  { sender: 'priya', safeTo: 'vikram', safeAmount: 680, flaggedTo: 'arjun', flaggedAmount: 24100 },
  { sender: 'amit', safeTo: 'kavya', safeAmount: 2100, flaggedTo: 'deepak', flaggedAmount: 38400 },
  { sender: 'neha', safeTo: 'arjun', safeAmount: 975, flaggedTo: 'rajesh', flaggedAmount: 26000 },
  { sender: 'rohit', safeTo: 'deepak', safeAmount: 1650, flaggedTo: 'sharanagouda', flaggedAmount: 31800 },
  { sender: 'ananya', safeTo: 'rajesh', safeAmount: 1250, flaggedTo: 'sainath', flaggedAmount: 26950 },
  { sender: 'vikram', safeTo: 'sharanagouda', safeAmount: 780, flaggedTo: 'priya', flaggedAmount: 42100 },
  { sender: 'kavya', safeTo: 'sainath', safeAmount: 1920, flaggedTo: 'amit', flaggedAmount: 30000 }
];

const demoPairBySender = new Map(demoPairs.map(pair => [pair.sender, pair]));
const userByUsername = new Map(data.users.map(user => [user.username.toLowerCase(), user]));
const profileByUsername = {
  junaid: { monthlyRate: 1.2, spendingScale: 0.78 },
  rajesh: { monthlyRate: 3, spendingScale: 1.02 },
  sharanagouda: { monthlyRate: 2, spendingScale: 0.92 },
  sainath: { monthlyRate: 3.5, spendingScale: 1.18 },
  priya: { monthlyRate: 1.3, spendingScale: 0.82 },
  amit: { monthlyRate: 2.5, spendingScale: 1.12 },
  neha: { monthlyRate: 3.8, spendingScale: 1.28 },
  rohit: { monthlyRate: 2, spendingScale: 0.96 },
  ananya: { monthlyRate: 3.1, spendingScale: 1.08 },
  vikram: { monthlyRate: 1.2, spendingScale: 0.86 },
  kavya: { monthlyRate: 3.7, spendingScale: 1.24 },
  arjun: { monthlyRate: 1.8, spendingScale: 0.9 },
  deepak: { monthlyRate: 2.9, spendingScale: 1.15 }
};
const missingUsers = demoPairs.flatMap(pair => [pair.sender, pair.safeTo, pair.flaggedTo])
  .filter(username => !userByUsername.has(username));

if (missingUsers.length) {
  throw new Error(`Demo scenario usernames not found: ${Array.from(new Set(missingUsers)).join(', ')}`);
}

const routineNotes = [
  'Groceries and household supplies',
  'Shared utility bill',
  'Dinner split',
  'Travel expenses',
  'Shopping contribution',
  'Fuel expenses',
  'Medical expense',
  'School or course fees',
  'Household contribution',
  'Personal transfer',
  'Mobile and internet bill',
  'Subscription payment'
];
const timeBands = [
  { min: 7, max: 10, weight: 18 },
  { min: 11, max: 14, weight: 27 },
  { min: 15, max: 17, weight: 20 },
  { min: 18, max: 21, weight: 27 },
  { min: 22, max: 23, weight: 6 },
  { min: 0, max: 5, weight: 2 }
];
const historicalFlagAmounts = [
  21800, 26350, 33750, 24100, 38400, 22750, 31800, 26950, 42100, 29750,
  24600, 35200, 20950, 44800, 27450, 39600, 23100, 32500, 48750, 29100
];
const historicalFlagHours = [2, 10, 14, 20, 23, 9, 16, 1, 18, 22, 8, 3, 12, 19, 0, 15, 21, 5, 11, 17];
const dayMs = 24 * 60 * 60 * 1000;

function randomTime() {
  let roll = random() * timeBands.reduce((sum, band) => sum + band.weight, 0);
  for (const band of timeBands) {
    roll -= band.weight;
    if (roll < 0) return { hour: randomInt(band.min, band.max), minute: randomInt(0, 59) };
  }
  return { hour: 12, minute: 0 };
}

function timestampAtLocal(dateKey, hour, minute, second = randomInt(0, 59)) {
  return new Date(`${dateKey}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000+05:30`).toISOString();
}

function timestampForRoutineDate(dateKey) {
  let { hour, minute } = randomTime();
  if (dateKey === localToday) {
    const currentMinute = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();
    if (hour * 60 + minute > currentMinute) {
      const boundedMinute = randomInt(0, Math.max(currentMinute, 0));
      hour = Math.floor(boundedMinute / 60);
      minute = boundedMinute % 60;
    }
  }
  return timestampAtLocal(dateKey, hour, minute);
}

function randomRoutineAmount(user, timestamp) {
  const roll = random();
  let amount;
  if (roll < 0.56) amount = randomInt(120, 900);
  else if (roll < 0.88) amount = randomInt(700, 2800);
  else if (roll < 0.98) amount = randomInt(2500, 7000);
  else amount = randomInt(7000, 9000);
  const scale = profileByUsername[user.username.toLowerCase()]?.spendingScale || 1;
  amount = Math.max(100, Math.round((amount * scale) / 10) * 10);
  if (demoPairBySender.has(user.username.toLowerCase()) && new Date(timestamp).getTime() >= recentCutoff) {
    amount = Math.min(amount, 4000);
  }
  return amount;
}

function chooseDayOfMonth(year, monthIndex, firstDay, lastDay) {
  const preferWeekend = random() < 0.24;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const day = randomInt(firstDay, lastDay);
    const weekday = new Date(Date.UTC(year, monthIndex, day)).getUTCDay();
    const isWeekend = weekday === 0 || weekday === 6;
    if (isWeekend === preferWeekend) return day;
  }
  return randomInt(firstDay, lastDay);
}

function recipientFavorites(sender) {
  const pair = demoPairBySender.get(sender.username.toLowerCase());
  const safeRecipient = pair ? userByUsername.get(pair.safeTo) : null;
  const excludedRiskRecipient = pair ? pair.flaggedTo : null;
  const candidates = shuffled(activeUsers.filter(user =>
    user.id !== sender.id &&
    user.username.toLowerCase() !== excludedRiskRecipient &&
    (!safeRecipient || user.id !== safeRecipient.id)
  ));
  return [...(safeRecipient ? [safeRecipient] : []), ...candidates.slice(0, 2)];
}

const favoritesBySender = new Map(regularUsers.map(user => [user.id, recipientFavorites(user)]));
const recentCutoff = now.getTime() - 30 * dayMs;

function routineRecipient(sender, timestamp) {
  const pair = demoPairBySender.get(sender.username.toLowerCase());
  const isRecent = new Date(timestamp).getTime() >= recentCutoff;
  const eligible = activeUsers.filter(user =>
    user.id !== sender.id &&
    !(isRecent && pair && user.username.toLowerCase() === pair.flaggedTo)
  );
  const favorites = (favoritesBySender.get(sender.id) || [])
    .filter(user => eligible.some(candidate => candidate.id === user.id));
  if (favorites.length && random() < 0.76) return choose(favorites);
  return choose(eligible.length ? eligible : activeUsers.filter(user => user.id !== sender.id));
}

regularUsers.forEach((user, index) => {
  const balance = Math.round((55000 + random() * 125000) / 100) * 100;
  user.balance = balance;
  user.transferLimits = {
    daily: 60000 + randomInt(0, 25000),
    monthly: 300000 + randomInt(0, 200000)
  };
});

let sequence = 1;
const transactions = [];
const alerts = [];

function addTransaction({ from, to, amount, timestamp, note = '' }) {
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
    status: 'confirmed',
    blockNumber: null,
    timestamp,
    note,
    suspicionScore: 0,
    suspicious: false,
    suspicionReasons: [],
    severity: 'low',
    transactionType: 'transfer',
    chain: 'internal'
  };
  transactions.push(transaction);
  return transaction;
}

const months = [];
for (let cursor = new Date(Date.UTC(2026, 4, 1)); cursor <= endDate;) {
  months.push({ year: cursor.getUTCFullYear(), monthIndex: cursor.getUTCMonth() });
  cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
}

regularUsers.forEach(sender => {
  const profile = profileByUsername[sender.username.toLowerCase()] || { monthlyRate: 5, spendingScale: 1 };
  for (const month of months) {
    const daysInMonth = new Date(Date.UTC(month.year, month.monthIndex + 1, 0)).getUTCDate();
    const lastDay = month.year === endDate.getUTCFullYear() && month.monthIndex === endDate.getUTCMonth()
      ? endDate.getUTCDate()
      : daysInMonth;
    const expectedCount = profile.monthlyRate * (lastDay / daysInMonth);
    const variance = Math.sqrt(Math.max(expectedCount, 1)) * (random() - 0.5) * 1.8;
    const count = poisson(expectedCount);

    for (let index = 0; index < count; index += 1) {
      const day = chooseDayOfMonth(month.year, month.monthIndex, 1, lastDay);
      const dateKey = `${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const timestamp = timestampForRoutineDate(dateKey);
      addTransaction({
        from: sender,
        to: routineRecipient(sender, timestamp),
        amount: randomRoutineAmount(sender, timestamp),
        timestamp,
        note: choose(routineNotes)
      });
    }
  }
});

for (const pair of demoPairs) {
  const sender = userByUsername.get(pair.sender);
  const safeRecipient = userByUsername.get(pair.safeTo);
  const recentSafeTransfer = transactions.some(transaction =>
    transaction.fromUserId === sender.id &&
    transaction.toUserId === safeRecipient.id &&
    new Date(transaction.timestamp).getTime() >= recentCutoff
  );

  if (!recentSafeTransfer) {
    const daysAgo = randomInt(3, 24);
    const dateKey = new Date(now.getTime() - daysAgo * dayMs + istOffsetMinutes * 60 * 1000).toISOString().slice(0, 10);
    addTransaction({
      from: sender,
      to: safeRecipient,
      amount: Math.round((pair.safeAmount * (0.85 + random() * 0.3)) / 10) * 10,
      timestamp: timestampForRoutineDate(dateKey),
      note: choose(routineNotes)
    });
  }
}

historicalFlagAmounts.forEach((amount, index) => {
  const sender = activeUsers[index % activeUsers.length];
  const pair = demoPairBySender.get(sender.username.toLowerCase());
  const preferredRiskRecipient = index < demoPairs.length && pair
    ? userByUsername.get(pair.flaggedTo)
    : null;
  const possibleRecipients = activeUsers.filter(user =>
    user.id !== sender.id &&
    user.id !== (pair ? userByUsername.get(pair.safeTo).id : null) &&
    user.id !== (pair ? userByUsername.get(pair.flaggedTo).id : null)
  );
  const riskRecipient = preferredRiskRecipient || choose(possibleRecipients);
  const monthIndex = 4 + Math.floor(index * 6 / historicalFlagAmounts.length);
  const year = 2026;
  const day = randomInt(4, 26);
  const hour = historicalFlagHours[index];
  const minute = randomInt(0, 59);
  const dateKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const timestamp = timestampAtLocal(dateKey, hour, minute);
  addTransaction({
    from: sender,
    to: riskRecipient,
    amount,
    timestamp,
    note: 'High-value transfer flagged for review'
  });
});

const { analyzeTransaction } = require('../ml/anomalyDetector');
const chronologicalTransactions = transactions.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
const scoringHistory = [];
// Replay each synthetic transfer in time order so its score reflects only prior activity.
chronologicalTransactions.forEach(transaction => {
  const analysis = analyzeTransaction({
    fromUserId: transaction.fromUserId,
    toUserId: transaction.toUserId,
    amount: transaction.amount,
    timestamp: transaction.timestamp,
    history: scoringHistory
  });

  transaction.suspicionScore = analysis.suspicionScore;
  transaction.suspicious = analysis.suspicious;
  transaction.suspicionReasons = analysis.suspicionReasons;
  transaction.severity = analysis.severity;
  transaction.status = analysis.suspicious ? 'flagged' : 'confirmed';

  if (analysis.suspicious) {
    alerts.push({
      id: `demo-alert-${String(alerts.length + 1).padStart(3, '0')}`,
      type: 'suspicious_transaction',
      severity: analysis.severity,
      transactionId: transaction.id,
      userId: transaction.fromUserId,
      message: `Synthetic historical alert: ${analysis.suspicionReasons.join(', ')}`,
      timestamp: transaction.timestamp,
      resolved: false,
      resolvedBy: null,
      resolvedAt: null
    });
  }

  scoringHistory.push(transaction);
});

data.transactions = chronologicalTransactions.slice().reverse();
data.alerts = alerts;
data.helpRequests = data.helpRequests || [];
data.systemLogs = data.systemLogs || [];
fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

const daytimeTimestamp = timestampAtLocal(localToday, 12, 30, 0);
const demoResults = demoPairs.map(pair => {
  const sender = userByUsername.get(pair.sender);
  const safeRecipient = userByUsername.get(pair.safeTo);
  const flaggedRecipient = userByUsername.get(pair.flaggedTo);
  return {
    pair,
    safe: analyzeTransaction({ fromUserId: sender.id, toUserId: safeRecipient.id, amount: pair.safeAmount, timestamp: daytimeTimestamp }),
    flagged: analyzeTransaction({ fromUserId: sender.id, toUserId: flaggedRecipient.id, amount: pair.flaggedAmount, timestamp: daytimeTimestamp })
  };
});

const failedSafe = demoResults.filter(result => result.safe.suspicious);
const failedFlagged = demoResults.filter(result => !result.flagged.suspicious);
if (failedSafe.length || failedFlagged.length) {
  throw new Error(`Demo detector validation failed: ${failedSafe.length} safe case(s) flagged, ${failedFlagged.length} flagged case(s) not flagged.`);
}

const routineTransactions = transactions.filter(transaction => !transaction.suspicious);
const sortedAmounts = routineTransactions.map(transaction => transaction.amount).sort((a, b) => a - b);
const median = sortedAmounts[Math.floor((sortedAmounts.length - 1) * 0.5)];
const percentile90 = sortedAmounts[Math.floor((sortedAmounts.length - 1) * 0.9)];
const userCounts = regularUsers.map(user => `${user.username}:${transactions.filter(tx => tx.fromUserId === user.id).length}`).join(', ');
const start = transactions.reduce((earliest, tx) => tx.timestamp < earliest ? tx.timestamp : earliest, transactions[0].timestamp);
const end = transactions.reduce((latest, tx) => tx.timestamp > latest ? tx.timestamp : latest, transactions[0].timestamp);

console.log(`Created ${transactions.length} synthetic transactions for ${regularUsers.length} user accounts.`);
console.log(`Date range: ${start} through ${end} (India local end date: ${localToday}).`);
console.log(`Historical outcomes: ${routineTransactions.length} routine, ${alerts.length} flagged (${((alerts.length / transactions.length) * 100).toFixed(1)}% flagged).`);
console.log(`Routine amounts: median ₹${median}, 90th percentile ₹${percentile90}, range ₹${sortedAmounts[0]}–₹${sortedAmounts[sortedAmounts.length - 1]}.`);
console.log(`Transactions per account: ${userCounts}.`);
console.log('Validated live demo pairs (all safe cases below threshold; all flagged cases above threshold):');
demoResults.forEach(({ pair, safe, flagged }) => {
  console.log(`  ${pair.sender} → ${pair.safeTo} ₹${pair.safeAmount} (safe ${safe.suspicionScore}) | ${pair.sender} → ${pair.flaggedTo} ₹${pair.flaggedAmount} (flagged ${flagged.suspicionScore})`);
});
