import { Group } from 'three';

/** 学生布置入口。以门内地面中心为原点，1 单位为 1 米，向房间深处是 -Z，向上是 +Y。 */
export function createStudentContent(): Group {
  const content = new Group();
  content.name = 'student-room-content';
  // 在这里用 content.add(...) 放置自己的物件。
  return content;
}
