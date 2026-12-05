/** @type {import('next').NextConfig} */
const nextConfig = {
  // 运行镜像只带 standalone 产物 + Prisma 迁移工具链，不整树拷 node_modules
  output: 'standalone',
  // 不暴露框架指纹
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
  // 这些包带原生/WASM 产物，交给运行时 require，避免打包器试图内联
  serverExternalPackages: [
    '@prisma/client',
    'unpdf',
    'quickjs-wasi',
    '@earendil-works/pi-coding-agent',
  ],
};

export default nextConfig;
