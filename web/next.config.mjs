/** @type {import('next').NextConfig} */
const nextConfig = {
  // 这些包带原生/WASM 产物，交给运行时 require，避免打包器试图内联
  serverExternalPackages: [
    '@prisma/client',
    'unpdf',
    'quickjs-wasi',
    '@earendil-works/pi-coding-agent',
  ],
};

export default nextConfig;
