const init = require("./app");
const express = require("express");
const server = express();
server.disable("x-powered-by");
const ready = init().catch(error => {
  console.error(error.code || error.message);
  return null;
});
server.use(async (req, res, next) => {
  const app = await ready;
  if (!app) return res.status(503).send("Service unavailable");
  app(req, res, next);
});
server.listen(Number(process.env.PORT || 3000),
  process.env.LOCAL_SQLITE === "1" && process.env.NODE_ENV !== "production" ? "127.0.0.1" : "0.0.0.0");
