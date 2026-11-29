const eslint = require("@eslint/js");
const prettier = require("eslint-plugin-prettier/recommended");
const globals = require("globals");
const tseslint = require("typescript-eslint");

module.exports = [
    {
        ignores: [
            "dist/",
            "node_modules/",
            "__mocks__/",
            "config/",
            "src/loaders/ColladaLoader.js",
            "src/loaders/GLTFLoader.js",
            "src/loaders/FBXLoader.js",
            "src/lib/fflate.js",
            "src/models/SkeletonUtils.js",
            "src/controls/Orbit.js",
            "src/controls/Transform.js",
            "src/controls/TransformGizmo.js",
            "src/fx/materials/Ocean.js",
            "src/fx/materials/Water.old.js",
            "src/fx/materials/Mirror.js",
            "src/scripts/builtin/SmoothCameraFollow.js",
        ],
    },
    eslint.configs.recommended,
    prettier,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            globals: {
                ...globals.browser,
                requestNextFrame: "readonly",
                global: "readonly",
            },
        },
        rules: {
            "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
            "no-console": "off",
            "no-dupe-class-members": "warn",
            "no-empty": ["error", { allowEmptyCatch: true }],
            "prettier/prettier": ["error", { endOfLine: "auto" }],
        },
    },
    ...tseslint.configs.recommended.map(config => ({ ...config, files: ["**/*.ts"] })),
    {
        files: ["**/*.ts"],
        rules: {
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unused-vars": [
                "warn",
                { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
            ],
            // superseded by the TypeScript-aware rule above
            "no-unused-vars": "off",
        },
    },
    {
        files: ["**/__tests__/**/*.js", "**/*.test.js"],
        languageOptions: {
            globals: {
                ...globals.jest,
                ...globals.commonjs,
            },
        },
    },
    {
        files: ["src/physics/worker/**/*.{js,ts}"],
        languageOptions: {
            globals: {
                Ammo: "readonly",
                postMessage: "readonly",
                importScripts: "readonly",
            },
        },
    },
    {
        files: ["src/lib/features.{js,ts}"],
        languageOptions: {
            globals: {
                ActiveXObject: "readonly",
            },
        },
    },
];
