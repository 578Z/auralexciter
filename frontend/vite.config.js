import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      // 将所有 /process_file 和 /get_func_list 的请求
      // 代理到后端Flask服务器
      '/process_file': 'http://127.0.0.1:5000',
      '/get_func_list': 'http://127.0.0.1:5000',
      '/fit_apfs': 'http://127.0.0.1:5000', // ++ 添加这一行规则
    },
  },
});