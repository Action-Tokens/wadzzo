import { nextConfig } from "@wadzzo/eslint-config";

// nextConfig for the React hooks rules (the window is all hooks).
export default nextConfig({ tsconfigRootDir: import.meta.dirname });
