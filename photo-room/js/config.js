/** 사진방 설정 — 기존 코리아 에코크린 앱과 같은 Supabase 프로젝트를 씁니다. */
export const SUPABASE_URL = 'https://magwvjtnxlewumojlpwz.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_NlQSfz427AKLAqj67s6YVw_4u3FHa3H';
export const BUCKET = 'ecoclean-files';
export const PHOTO_PREFIX = 'photo-room/photos';

/** 사진방 전용 저장소 (기존 ecoclean_items 와 무관한 새 테이블 · RPC) */
export const RPC = {
  enter: 'kec_photo_room_enter',
  read: 'kec_photo_room_read',
  put: 'kec_photo_room_put',
  remove: 'kec_photo_room_delete',
  /** v2.31.0 — 사진방 코드를 확인한 기기에만 Storage 업로드 권한(12시간)을 줍니다. */
  grantUpload: 'kec_grant_upload',
};

/** 화면에 보여줄 업종 이름 */
export const CATEGORY_LABEL = {
  office: '사무실',
  hospital: '병원',
  retail: '상가',
  gym: '헬스장',
  academy: '학원',
  building: '건물 관리',
  coworking: '공유오피스',
  daycare: '어린이집',
  etc: '기타',
};
