import Input from "../../core/input/Input";
import BaseScript from "../BaseScript";
import Physics from "../../physics";

export interface CarState {
    acceleration: boolean;
    braking: boolean;
    right: boolean;
    left: boolean;
}

export interface BaseCarOptions {
    wheels: { uuid: () => string }[];
    accelerationKey?: string;
    brakingKey?: string;
    rightKey?: string;
    leftKey?: string;
    autostart?: boolean;
    [key: string]: any;
}

export default class BaseCar extends BaseScript {
    declare car: any;
    declare wheels: BaseCarOptions["wheels"];
    declare state: CarState;
    declare accelerationKey: string;
    declare brakingKey: string;
    declare rightKey: string;
    declare leftKey: string;
    declare engineStarted: boolean;

    constructor() {
        super("BaseCar");
    }

    start(element: any, options: BaseCarOptions): void {
        const {
            wheels,
            accelerationKey = "w",
            brakingKey = "s",
            rightKey = "d",
            leftKey = "a",
            autostart = true,
            ...physicsOptions
        } = options;

        this.car = element;
        this.wheels = wheels;

        this.state = {
            acceleration: false,
            braking: false,
            right: false,
            left: false,
        };

        this.accelerationKey = accelerationKey;
        this.brakingKey = brakingKey;
        this.rightKey = rightKey;
        this.leftKey = leftKey;

        this.engineStarted = autostart;

        Input.enable();
        Input.keyboard.listenTo([accelerationKey, brakingKey, rightKey, leftKey]);
        Physics.addVehicle(this.car, { wheels: wheels.map(w => w.uuid()), ...physicsOptions });
    }

    startEngine(): void {
        this.engineStarted = true;
    }

    stopEngine(): void {
        this.engineStarted = false;
    }

    handleInput(): void {
        this.state.acceleration = Input.keyboard.isPressed(this.accelerationKey);
        this.state.braking = Input.keyboard.isPressed(this.brakingKey);
        this.state.right = Input.keyboard.isPressed(this.rightKey);
        this.state.left = Input.keyboard.isPressed(this.leftKey);
    }

    sendCarUpdate(): void {
        Physics.updateBodyState(this.car, this.state);
    }

    update(_dt?: number): void {
        if (this.engineStarted) {
            this.handleInput();
            this.sendCarUpdate();
        }
    }
}
