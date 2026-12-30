const express = require("express");
const validate = require("../middleware/validate");
const {
  createRouteSchema,
  updateRouteSchema,
  routeIdParamSchema,
  listRoutesQuerySchema,
  deleteRouteQuerySchema,
} = require("../validators/routeValidator");
const {
  listRoutes,
  getRouteById,
  createRoute,
  updateRoute,
  resetRouteCircuit,
  deleteRoute,
} = require("../controllers/routeController");

const router = express.Router();

router.get("/", validate({ query: listRoutesQuerySchema }), listRoutes);
router.get("/:id", validate({ params: routeIdParamSchema }), getRouteById);
router.post("/", validate({ body: createRouteSchema }), createRoute);
router.patch(
  "/:id",
  validate({ params: routeIdParamSchema, body: updateRouteSchema }),
  updateRoute
);
router.post(
  "/:id/reset-circuit",
  validate({ params: routeIdParamSchema }),
  resetRouteCircuit
);
router.delete(
  "/:id",
  validate({ params: routeIdParamSchema, query: deleteRouteQuerySchema }),
  deleteRoute
);

module.exports = router;
