// 加入同一份測試 bundle，使觀察頁的 Provider、場所和人物檔案共用同一個 React context。
import { CharacterAppearanceProvider } from '../../components/character-appearance';
import PlaceScene from '../../components/place-scene';
import CharacterProfile from '../../components/character-profile';

export default { CharacterAppearanceProvider, PlaceScene, CharacterProfile };
