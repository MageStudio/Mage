export const generateUUID = (): string => {
    const s4 = () =>
        Math.floor((1 + Math.random()) * 0x10000)
            .toString(16)
            .substring(1);

    return s4() + s4();
};

export const generateRandomName = (prefix: string): string => `${prefix}_${generateUUID()}`;
