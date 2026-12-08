# Prisma — sistema de pedidos para várias lojas

Feito a partir do sistema da Mota Lanches. Um site só e um banco só (Supabase "sistema-lojas") atendem **todas as lojas**.
Cores: fundo preto, creme e roxo neon. Linguagem neutra (serve para qualquer tipo de loja).

## Links de cada loja
| Para quem | Link |
|---|---|
| Clientes (catálogo) | `endereço-do-site/?loja=nome-da-loja` |
| Dona da loja (painel) | `endereço-do-site/admin.html?loja=nome-da-loja` |
| Você, Prisma (criar lojas) | `endereço-do-site/prisma.html` |

## Páginas
| Arquivo | O que é |
|---|---|
| `index.html` | Catálogo com categorias, busca e barra da sacola |
| `produto.html` | Página do produto: foto, tirar itens, extras, "combina com", quantidade |
| `carrinho.html` | Sacola e finalização (entrega/retirada, pagamento, cupom) |
| `pedido.html` | Acompanhar o pedido e "Meus pedidos" |
| `admin.html` | Painel da loja |
| `prisma.html` | Página da administradora: criar lojas, mensalidade e quem entra em cada painel |
| `politica.html` | Política de privacidade |
| `banco.sql` | Código do banco (roda uma vez no Supabase) |

## Segurança
- Só a chave **pública** do Supabase fica no `assets/js/config.js`. Nunca a chave secreta / service_role.
- O total do pedido é calculado no banco (função `criar_pedido`).
- Cada loja só vê e só mexe nas próprias coisas.
