export function stubModuleCode(name: any) {
  const message = `${name} is excluded from the react-native-weapp build and is not available on WeChat`;
  return `const target = function () {};
const stub = new Proxy(target, {
  get(current, property) {
    if (property === '__esModule') return true;
    if (property === 'then') return undefined;
    if (property === Symbol.toPrimitive) return () => '';
    return stub;
  },
  apply() { throw new Error(${JSON.stringify(message)}); },
  construct() { throw new Error(${JSON.stringify(message)}); },
});
module.exports = stub;
`;
}
