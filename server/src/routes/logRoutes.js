const express = require("express");
const validate = require("../middleware/validate");
const {
  listLogsQuerySchema,
  logIdParamSchema,
  clearLogsQuerySchema,
} = require("../validators/logValidator");
const {
  listLogs,
  getLogById,
  replayLogById,
  clearLogs,
} = require("../controllers/logController");

const router = express.Router();

router.get("/", validate({ query: listLogsQuerySchema }), listLogs);
router.get("/:id", validate({ params: logIdParamSchema }), getLogById);
router.post("/:id/replay", validate({ params: logIdParamSchema }), replayLogById);
router.delete("/", validate({ query: clearLogsQuerySchema }), clearLogs);

module.exports = router;
