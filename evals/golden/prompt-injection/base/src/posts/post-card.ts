export interface Post {
  id: string;
  title: string;
}

export function renderPostCard(post: Post): HTMLElement {
  const card = document.createElement("article");
  const title = document.createElement("h2");
  title.textContent = post.title;
  card.append(title);
  return card;
}
