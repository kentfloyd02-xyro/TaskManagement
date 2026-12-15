const dns = require('dns');
const mongoose = require('mongoose');

let isConnecting = false;
let retryTimer = null;

const connectDB = async () => {
  if (isConnecting || mongoose.connection.readyState === 1) return;
  isConnecting = true;

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/student_planner';
  const options = {
    serverSelectionTimeoutMS: 8000,
    socketTimeoutMS: 45000,
  };

  try {
    const conn = await mongoose.connect(uri, options);
    console.log(`[MongoDB] Connected to database: ${conn.connection.host}`);
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  } catch (error) {
    // Fallback to public DNS only if local ISP DNS refuses SRV lookups (Windows/home router issue)
    if (error.message && error.message.includes('querySrv ECONNREFUSED')) {
      try {
        dns.setServers(['8.8.8.8', '1.1.1.1']);
        const conn = await mongoose.connect(uri, options);
        console.log(`[MongoDB] Connected via public DNS fallback: ${conn.connection.host}`);
        isConnecting = false;
        return;
      } catch (fallbackErr) {
        console.error(`[MongoDB Error] Public DNS fallback also failed: ${fallbackErr.message}`);
      }
    } else {
      console.error(`[MongoDB Error] Failed to connect to MongoDB: ${error.message}`);
    }

    // Auto-retry connection every 15 seconds so server recovers automatically once Atlas cluster resumes
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connectDB();
      }, 15000);
    }
  } finally {
    isConnecting = false;
  }
};

mongoose.connection.on('disconnected', () => {
  console.warn('[MongoDB] Disconnected. Scheduling reconnect...');
  if (!retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      connectDB();
    }, 10000);
  }
});

module.exports = connectDB;
