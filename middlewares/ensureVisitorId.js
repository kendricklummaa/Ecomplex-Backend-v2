import { v4 as uuidv4 } from "uuid";

export const ensureVisitorId = (req, res, next) => {
  let visitorId = req.cookies?.visitor_id;

  if (!visitorId) {
    visitorId = uuidv4();

    res.cookie("visitor_id", visitorId, {
      httpOnly: true, // hide from JS
      secure: true, // required for HTTPS
      sameSite: "None", // allow cross-site
      path: "/", // global
      maxAge: 1000 * 60 * 60 * 24 * 365, // 1 year
    });

    console.info(`[VisitorID] New visitor: ${visitorId}`);
  }

  req.visitorId = visitorId;
  next();
};
