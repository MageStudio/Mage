import Entity from "./entities/Entity";
import Element from "./entities/Element";
import Camera from "./entities/camera";
import { FOLLOW_DEFAULTS, FOLLOW_LIMITS, getFollowOffset } from "./entities/cameraFollow";

import {
    Line,
    CurveLine,
    Plane,
    Box,
    Cube,
    Sphere,
    Cylinder,
    Grid,
    Axes,
    Sprite,
    HelperSprite,
    Label,
    Cone,
} from "./entities";

import { ENTITY_TYPES, ENTITY_EVENTS } from "./entities/constants";

import ProtonLibrary from "three.proton";

import Audio, { AUDIO_RAMPS } from "./audio/Audio";
import AmbientSound from "./audio/ambientSound";
import DirectionalSound from "./audio/directionalSound";
import Sound from "./audio/sound";
import type { SoundPlayOptions, SoundPlayMode } from "./audio/sound";

import * as THREE from "three";
import { Vector3, EventDispatcher } from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import Level, { author } from "./core/Level";

import Universe from "./core/universe";

import Color from "./lib/Color";
import PALETTES from "./lib/palettes";

import Features, { FEATURES } from "./lib/features";
import * as math from "./lib/math";
import * as strings from "./lib/strings";
import * as uuid from "./lib/uuid";
import * as workers from "./lib/workers";
import * as easing from "./lib/easing";
import * as map from "./lib/map";
import * as object from "./lib/object";

import Stats from "./core/Stats";
import Config from "./core/config";
import GameRunner from "./runner/GameRunner";
import Router from "./router/Router";
import State from "./state";
import Analytics from "./analytics";
export type { AnalyticsEvent, AnalyticsProperties, AnalyticsReceiver } from "./analytics";
import Scene from "./core/Scene";
import Instancing from "./core/Instancing";
import { Importer } from "./core/Importer";
import { Exporter } from "./core/Exporter";
import Scripts, { BUILTIN } from "./scripts/Scripts";

import Controls, { CONTROL_EVENTS, THREEJS_CONTROL_EVENTS } from "./controls/Controls";
import * as controls_contants from "./controls/constants";

import Physics, { PHYSICS_EVENTS, PHYSICS_CONSTANTS, physicsUtils } from "./physics";

import * as material_constants from "./materials/constants";

import * as hitboxUtils from "./physics/hitbox";

import * as inferno from "inferno";
import { createElement } from "inferno-create-element";
import LabelComponent from "./ui/LabelComponent";
import UI from "./ui/hud";
import Fonts from "./ui/hud/fonts";

import * as lib_constants from "./lib/constants";
import * as functions from "./lib/functions";

import BaseScript from "./scripts/BaseScript";

import Input, { INPUT_EVENTS } from "./core/input/Input";

import AmbientLight from "./lights/ambientLight";
import SunLight from "./lights/SunLight";
import PointLight from "./lights/pointLight";
import SpotLight from "./lights/SpotLight";
import HemisphereLight from "./lights/HemisphereLight";
import Lights from "./lights/Lights";
import * as light_contants from "./lights/constants";

// import LightLoader from "./loaders/LightLoader";
// import MeshLoader from "./loaders/MeshLoader";

import Atmosphere from "./fx/materials/Atmosphere";
import Mirror from "./fx/materials/MirrorElement";
import Ocean from "./fx/materials/Ocean";
import Water from "./fx/materials/Water";

import Sky from "./fx/scenery/Sky";
import Skybox from "./fx/scenery/Skybox";

import Shader from "./fx/shaders/shader";

import Particles, { PARTICLES } from "./fx/particles/Particles";

import ParticleEmitter from "./fx/particles/ParticleEmitter";
import ProtonParticleEmitter from "./fx/particles/ProtonParticleEmitter";
import ParticleEmitterGroup from "./fx/particles/ParticleEmitterGroup";

import Fire from "./fx/particles/Fire";
import Burst from "./fx/particles/Burst";
import Explosion from "./fx/particles/Explosion";
import Trail from "./fx/particles/Trail";
import Rain from "./fx/particles/Rain";
import Snow from "./fx/particles/Snow";
import Fountain from "./fx/particles/Fountain";

import Images from "./images/Images";
import Models from "./models/Models";
import PostProcessing from "./fx/postprocessing/PostProcessing";

import * as rxjs from "rxjs";
import * as xstate from "xstate";

const constants = {
    ...lib_constants,
    ...light_contants,
    ...material_constants,
    ...controls_contants,
};

// three.proton ships no types. Without an explicit one, the merged declarations drop this export.
const Proton: any = ProtonLibrary;

export {
    author,
    Importer,
    Exporter,
    Entity,
    Element,
    ENTITY_TYPES,
    ENTITY_EVENTS,
    Level,
    FEATURES,
    Features,
    Config,
    State as state,
    Analytics as analytics,
    Scene,
    Instancing,
    Universe,
    Scripts,
    BUILTIN,
    Router,
    GameRunner,
    inferno,
    createElement,
    LabelComponent,
    Controls,
    CONTROL_EVENTS,
    THREEJS_CONTROL_EVENTS,
    Images,
    Models,
    Audio,
    PostProcessing,
    Particles,
    PARTICLES,
    ParticleEmitter,
    ProtonParticleEmitter,
    ParticleEmitterGroup,
    Proton,
    Fire,
    Burst,
    Explosion,
    Trail,
    Rain,
    Snow,
    Fountain,
    Physics,
    PHYSICS_EVENTS,
    PHYSICS_CONSTANTS,
    physicsUtils,
    hitboxUtils,
    // MeshLoader,
    // LightLoader,
    BaseScript,
    Input,
    INPUT_EVENTS,
    Line,
    CurveLine,
    Plane,
    Box,
    Cube,
    Cylinder,
    Sphere,
    Grid,
    Sprite,
    HelperSprite,
    Axes,
    Label,
    Cone,
    Camera,
    FOLLOW_DEFAULTS,
    FOLLOW_LIMITS,
    getFollowOffset,
    Sound,
    AUDIO_RAMPS,
    AmbientSound,
    DirectionalSound,
    AmbientLight,
    SunLight,
    PointLight,
    SpotLight,
    HemisphereLight,
    Lights,
    Atmosphere,
    Mirror,
    Ocean,
    Water,
    Skybox,
    Sky,
    Shader,
    Color,
    PALETTES,
    Vector3,
    EventDispatcher,
    math,
    strings,
    uuid,
    workers,
    constants,
    functions,
    easing,
    Stats,
    UI,
    Fonts,
    THREE,
    LineSegments2,
    LineSegmentsGeometry,
    LineMaterial,
    // Lets the editor draw a HULL collider as the convex wrap it actually is
    // rather than as its bounding box.
    ConvexGeometry,
    rxjs,
    xstate,
    map,
    object,
};

export type { SoundPlayOptions, SoundPlayMode };
