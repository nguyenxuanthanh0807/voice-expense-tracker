// Entry point cho Vercel (@vercel/node).
// Vercel cần module.exports là 1 handler/Express app, nên re-export app từ server.js
module.exports = require('../server').app;
