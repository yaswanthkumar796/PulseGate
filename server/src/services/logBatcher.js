const env = require("../config/env");
const RequestLog = require("../models/RequestLog");

const maxQueueSize = Math.max(env.LOG_BATCH_SIZE * 20, 1000);

let queue = [];
let timer = null;
let inFlightFlush = null;

let flushedCount = 0;
let droppedCount = 0;
let failedFlushCount = 0;

function enqueue(entry) {
  if (queue.length >= maxQueueSize) {
    queue.shift();
    droppedCount += 1;
  }

  queue.push(entry);

  if (queue.length >= env.LOG_BATCH_SIZE) {
    flush().catch(() => {});
  }
}

function flush() {
  if (inFlightFlush) {
    return inFlightFlush;
  }

  if (queue.length === 0) {
    return Promise.resolve(true);
  }

  const batch = queue.splice(0, env.LOG_BATCH_SIZE);

  inFlightFlush = RequestLog.insertMany(batch, { ordered: false })
    .then(() => {
      flushedCount += batch.length;
      return true;
    })
    .catch((err) => {
      console.error("Failed to flush request logs:", err.message);
      failedFlushCount += 1;

      const combined = [...batch, ...queue];
      if (combined.length > maxQueueSize) {
        const overflow = combined.length - maxQueueSize;
        droppedCount += overflow;
        queue = combined.slice(overflow);
      } else {
        queue = combined;
      }

      return false;
    })
    .finally(() => {
      inFlightFlush = null;
    });

  return inFlightFlush;
}

function start() {
  if (timer) {
    return;
  }

  timer = setInterval(() => {
    flush().catch(() => {});
  }, env.LOG_FLUSH_INTERVAL_MS);

  timer.unref();
}

async function flushNow() {
  if (inFlightFlush) {
    await inFlightFlush;
  }

  while (queue.length > 0) {
    const ok = await flush();
    if (!ok) {
      break;
    }
  }
}

async function shutdown() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  await flushNow();
}

function getStats() {
  return {
    pending: queue.length,
    maxQueueSize,
    flushedCount,
    droppedCount,
    failedFlushCount,
  };
}

module.exports = {
  enqueue,
  start,
  flush,
  flushNow,
  shutdown,
  getStats,
};
