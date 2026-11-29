const config = {
    presets: [
        ["@babel/preset-env", {
            "targets": {
                // Modern browsers that support WebGL, async/await, and ES modules
                "browsers": ["> 0.5%", "not dead", "not ie 11"]
            }
        }],
        ["@babel/preset-typescript", { allowDeclareFields: true }],
    ],
    plugins: [
        'babel-plugin-syntax-jsx',
        ["babel-plugin-inferno", {"imports": true}],
    ],
    env: {
        test: {
            presets: [
                ["@babel/preset-env", {
                    targets: {
                        node: "current",
                    },
                }],
                ["@babel/preset-typescript", { allowDeclareFields: true }],
            ],
        },
    },
    // Babel runs plugins before presets, so class-properties would see `declare`
    // fields before preset-typescript strips them and throw. Class transforms
    // therefore live in overrides (identical plugins for every env), and .ts files
    // run the TypeScript transform first. It is never applied to .js.
    overrides: [
        {
            test: /\.ts$/,
            plugins: [
                ["@babel/plugin-transform-typescript", { allowDeclareFields: true }],
                "@babel/plugin-proposal-class-properties",
                "@babel/plugin-transform-classes",
            ],
        },
        {
            exclude: /\.ts$/,
            plugins: [
                "@babel/plugin-proposal-class-properties",
                "@babel/plugin-transform-classes",
            ],
        },
    ],
};

module.exports = config;
