import { defineConfig, mergeConfig } from 'vite'
import baseConfig from './vite.config.js'

function singleFile() {
  return {
    name: 'cargoguard:sip-single-file',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const html = bundle['index.html']
        const chunks = Object.values(bundle).filter((file) => file.type === 'chunk')
        const css = Object.values(bundle).filter((file) => file.fileName.endsWith('.css'))
        const [app] = chunks
        if (!html || chunks.length !== 1 || !app.isEntry || app.imports.length || app.dynamicImports.length ||
            css.length !== 1 || Object.keys(bundle).length !== 3) {
          this.error('The SIP build must emit one HTML entry, one standalone script and one stylesheet.')
        }

        const scriptTag = /<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g
        const stylesheetTag = /<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"[^>]*>/g
        const scripts = [...html.source.matchAll(scriptTag)]
        const styles = [...html.source.matchAll(stylesheetTag)]
        if (scripts.length !== 1 || scripts[0][1] !== './' + app.fileName ||
            styles.length !== 1 || styles[0][1] !== './' + css[0].fileName) {
          this.error('The SIP HTML entry must reference the generated script and stylesheet.')
        }

        const code = app.code.replace(/<\/script/gi, (tag) => '<\\/' + tag.slice(2))
        const style = String(css[0].source).replace(/<\/style/gi, (tag) => '\\3c ' + tag.slice(1))
        html.source = html.source
          .replace(scriptTag, () => '<script type="module">\n' + code + '\n</script>')
          .replace(stylesheetTag, () => '<style>\n' + style + '\n</style>')
        delete bundle[app.fileName]
        delete bundle[css[0].fileName]
      },
    },
  }
}

export default mergeConfig(baseConfig, defineConfig({
  base: './',
  publicDir: false,
  define: { 'import.meta.env.SIP_EMBED': true },
  plugins: [singleFile()],
  build: {
    outDir: 'dist-sip',
    cssCodeSplit: false,
    assetsInlineLimit: () => true,
    modulePreload: false,
    rolldownOptions: {
      output: {
        codeSplitting: false,
        // SIP's upload filter scans generated JavaScript identifiers.
        minify: { mangle: { reserved: ['mc', 'mC', 'Mc', 'MC'] } },
      },
    },
  },
}))
