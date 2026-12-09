import babel from '@rollup/plugin-babel';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import json from '@rollup/plugin-json';
import replace from '@rollup/plugin-replace';

import { terser } from 'rollup-plugin-terser';
import webWorkerLoader from 'rollup-plugin-web-worker-loader';

export default {
    input: './src/index.ts',
    output: {
        file: './dist/mage.js',
        format: 'esm',
        compact: true,
        minifyInternalExports: false,
        name: 'M',
        globals: {
            process: {
                env: {
                    NODE_ENV: 'development'
                }
            }
        }
    },
    cache: true,
    perf: true,
    // An unresolved import would be published as is, and consumers' bundlers can't load it.
    onwarn(warning, warn) {
        if (warning.code === 'UNRESOLVED_IMPORT') {
            throw new Error(warning.message);
        }
        warn(warning);
    },
    plugins: [
        replace({
            'process.env.NODE_ENV': JSON.stringify('production')
        }),
        resolve({ extensions: ['.js', '.ts'] }),
        babel({
            extensions: ['.js', '.ts'],
            exclude: ['node_modules/**']
        }),
        commonjs(), 
        webWorkerLoader({
            pattern: /worker:(.+)/,
            targetPlatform: 'browser',
            extensions: ['.js', '.ts']
        }),
        // terser(),
        json()
    ]
}