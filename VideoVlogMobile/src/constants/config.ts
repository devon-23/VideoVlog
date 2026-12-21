import Constants from "expo-constants";

// In development, Expo's dev server runs on the same machine as the API
// server, so reuse its host (e.g. "10.0.0.27:8081") and swap the port.
// This keeps working when the router hands the Mac a new IP.
const devHost = Constants.expoConfig?.hostUri?.split(":")[0];

export const SERVER = devHost
   ? `http://${devHost}:3000`
   : "http://10.0.0.27:3000";
