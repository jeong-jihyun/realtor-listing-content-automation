import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
// 어느 코드가 배포됐는지 페이지 소스의 build 표시로 확인합니다
const build = (process.env.WORKERS_CI_COMMIT_SHA ?? "local").slice(0, 7);
export default defineConfig({ plugins: [react(), { name: "build-id", transformIndexHtml: (html) => html.replace("%BUILD%", build) }] });
