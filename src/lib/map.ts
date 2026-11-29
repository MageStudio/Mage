export const serializeMap = (map: any): string => {
    const reducer = (m: Map<any, any>) =>
        [...m].reduce((a, v) => {
            a[v[0]] = v[1];
            return a;
        }, {});
    const replacer = (key: string, value: any) => (value instanceof Map ? reducer(value) : value);

    return JSON.stringify(map, replacer);
};

export const deserialiseMap = (o: string): Map<string, any> => {
    const json = JSON.parse(o);
    const m = new Map();

    Object.keys(json).forEach(k => {
        m.set(k, json[k]);
    });

    return m;
};

export const populateMap = <T extends Map<any, any>>(map: T, data: Record<string, any>): T => {
    Object.keys(data).forEach(k => {
        map.set(k, data[k]);
    });

    return map;
};
