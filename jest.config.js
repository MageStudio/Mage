"use strict";

module.exports = {
    roots: ["<rootDir>/src"],

    testMatch: [
        "**/__tests__/**/*.test.js",
        "**/*.test.js",
    ],

    moduleFileExtensions: ["js", "ts", "json", "jsx", "tsx", "node"],

    transform: {
        "^.+\\.[jt]s$": "babel-jest",
    },

    moduleNameMapper: {
        // Rollup `worker:` imports have no jest resolver; stub them so modules
        // that pull in a web worker can be loaded in unit tests.
        "^worker:.*$": "<rootDir>/__mocks__/workerStub.js",
    },

    transformIgnorePatterns: [
        "/node_modules/(?!three/)",
    ],

    collectCoverageFrom: [
        "src/lib/**/*.{js,ts}",
        "src/entities/**/*.{js,ts}",
        "src/models/**/*.{js,ts}",
        "src/physics/**/*.{js,ts}",
        "src/images/**/*.{js,ts}",
        "!src/lib/fflate.{js,ts}",
        "!src/lib/workers.{js,ts}",
        "!src/physics/worker/index.{js,ts}",
    ],

    testEnvironment: "node",
};
