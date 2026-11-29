export const difference = (a: any[], b: any[]) => {
    const s = new Set(b);
    return a.filter(x => !s.has(x));
};
