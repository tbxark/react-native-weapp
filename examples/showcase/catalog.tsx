import ApiDemos from './ApiDemos';
import ExperimentalDemos from './ExperimentalDemos';
import ListDemos from './ListDemos';
import { InputDemos, TouchDemos } from './InteractionDemos';
import { LayoutDemos, TextImageDemos } from './LayoutDemos';
import { AnimationDemos, OverlayDemos, RouteDemos } from './PlatformDemos';
import { WeappDeviceDemos, WeappHostDemos, WeappOpenDemos } from './WeappDemos';

export const categories = [
  { id: 'layout', title: '布局', subtitle: 'Flex、测量、覆盖层、深层树', Component: LayoutDemos },
  { id: 'visual', title: '文字与图片', subtitle: '文字、截断、图片与缩放', Component: TextImageDemos },
  { id: 'wx-open', title: '开放能力', subtitle: '登录、头像、手机号、客服与授权设置', Component: WeappOpenDemos },
  { id: 'wx-device', title: '设备能力', subtitle: '剪贴板、定位、扫码、网络与电量', Component: WeappDeviceDemos },
  { id: 'wx-host', title: '宿主环境', subtitle: '基础库、页面栈与原生提示', Component: WeappHostDemos },
  { id: 'touch', title: '触摸', subtitle: '点击、长按、嵌套与触摸反馈', Component: TouchDemos },
  { id: 'input', title: '输入', subtitle: '输入框、开关、日期与时间', Component: InputDemos },
  { id: 'list', title: '列表', subtitle: '滚动、虚拟列表与分组', Component: ListDemos },
  { id: 'overlay', title: '弹层', subtitle: 'Modal、抽屉、刷新与状态栏', Component: OverlayDemos },
  { id: 'animation', title: '动画', subtitle: 'Animated、加载与进度条', Component: AnimationDemos },
  { id: 'api', title: '设备与生态', subtitle: '设备信息、系统 API、资源下载', Component: ApiDemos },
  { id: 'route', title: '路由', subtitle: '动态参数、入口链接与返回', Component: RouteDemos },
  { id: 'experimental', title: '实验组件', subtitle: '布局兼容与虚拟组件别名', Component: ExperimentalDemos },
];

export const tabs = [
  { route: 'index', title: '基础', subtitle: '布局、文字与图片', glyph: '基', categories: ['layout', 'visual'] },
  {
    route: 'weapp',
    title: '微信',
    subtitle: '开放能力、设备与宿主环境',
    glyph: '微',
    categories: ['wx-open', 'wx-device', 'wx-host'],
  },
  { route: 'interactions', title: '交互', subtitle: '触摸、输入与反馈', glyph: '交', categories: ['touch', 'input'] },
  { route: 'lists', title: '列表', subtitle: '窗口、分组与滚动', glyph: '列', categories: ['list'] },
  {
    route: 'platform',
    title: '平台',
    subtitle: '弹层、动画、设备与生态',
    glyph: '平',
    categories: ['overlay', 'animation', 'api', 'experimental'],
  },
  { route: 'routes', title: '路由', subtitle: '动态路由、参数与返回', glyph: '路', categories: ['route'] },
];

export function categoryById(id: string) {
  return categories.find((category) => category.id === id);
}

export function tabById(id: string) {
  return tabs.find((tab) => tab.route === id) ?? tabs[0];
}
