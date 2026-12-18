---
name: contract-flow
description: "Apply the harness Contract Flow convention when implementing Angular screens or Java business boundaries: approved contract ownership, generation from the same revision, backend business rules and frontend UI state. Triggers: creating a screen, page, component or feature; ViewModel, IView, IController, IModel, contract flow, MVVM, ports and adapters. Enforces existing interface and dependency conventions; not a replacement architecture."
---

# Contract Flow — Harness Convention

In this harness Contract Flow is mandatory for Angular screens and Java business boundaries. Angular gate conventions are in `stacks/angular/README.md`; Java rules are in this skill's `README-backend.md` and `stacks/java/skills/java-modulith-backend.md`. Only these boundaries require ports; do not impose interfaces on every entity/helper.

Business rules always belong in the backend. Frontend ModelView/services own UI state and generated-client calls, not formulas, business constants, limits, defaults or business-rule validations. Business data, constraints, defaults and validation decisions come through the backend's human-approved OpenAPI contract in either layout. Derivations below mean UI presentation only; permissions/eligibility are backend decisions, never inferred from frontend roles.

Contract Flow connects an approved contract with a clear owner to generated Java
DTOs and the frontend TypeScript client from the same revision. Backend business
rules stay backend-owned; frontend consumers own UI state and presentation.
Interfaces below define implementation boundaries; they are not new architecture.
See `README.md` for ownership, migration and the distinction from Hexagonal
(ports/adapters and dependency direction) and MVVM (view/viewmodel organization).

---

## Core Concept

Every screen has **three interface contracts** and **two implementation classes**:

```
IModel  ──┐
           ├──► ModelView    (service/class — owns data fetching + reactive state)
IView   ──┤
           │
IView   ──┤
           ├──► ViewController  (component — owns template binding + user actions)
IController ──┘
```

`IView` is the **shared port** — the contract between data and UI. The ViewController never knows how data is fetched. The ModelView never knows how it's displayed.

---

## Layer Map

| Layer | Role | File |
|---|---|---|
| **IModel** | Data operations contract | `*.contracts.ts` |
| **IView** | Reactive state contract (the shared port) | `*.contracts.ts` |
| **IController** | User action contract | `*.contracts.ts` |
| **ModelView** | Implements IModel + IView. Fetches data, produces reactive state | `*.viewmodel.ts` |
| **ViewController** | Implements IView + IController. Binds template, handles actions | `*.page.ts` / component |
| **View** | Pure template/markup — zero logic | `*.html` / JSX / template |

---

## Step-by-Step: Creating a Screen

### 1. Define the three contracts first

Before writing any implementation, define what each layer exposes:

```ts
// orders.contracts.ts

export interface IOrderModel {
  load(): void;
  create(data: CreateOrder): void;
  remove(id: string): void;
}

export interface IOrderView {
  readonly orders: Signal<Order[]>;
  readonly loading: Signal<boolean>;
  readonly saving: Signal<boolean>;
  readonly isEmpty: Signal<boolean>;    // derived state — still Signal<boolean>
  readonly canCreate: Signal<boolean>;  // backend-supplied decision
}

export interface IOrderController {
  load(): void;
  create(data: CreateOrder): void;
  remove(id: string): void;
}
```

### 2. Implement the ModelView

Knows data. Produces reactive state. Pure class — no UI concerns:

```ts
// orders.viewmodel.ts
@Injectable()
export class OrderViewModel implements IOrderModel, IOrderView {
  private readonly model = inject(OrderService);

  // ── IOrderView ───────────────────────────────────────────
  readonly orders  = signal<Order[]>([]);
  readonly loading = signal(false);
  readonly saving  = signal(false);
  readonly isEmpty  = computed(() => this.orders().length === 0 && !this.loading());
  readonly canCreate = computed(() => this.capabilities().canCreate);

  load(): void {
    this.loading.set(true);
    this.model.fetchOrders(this.userId).then(data => {
      this.orders.set(data);
      this.loading.set(false);
    });
  }

  create(data: CreateOrder): void { this.model.saveOrder(data); }
  remove(id: string): void { this.model.deleteOrder(id); }
}
```

### 3. Implement the ViewController

Knows UI. Injects the ModelView via IView. Handles user actions:

```ts
// orders.page.ts
@Component({
  selector: 'app-orders',
  standalone: true,
  providers: [OrderViewModel],   // scoped to this component — not singleton
  templateUrl: './orders.html',
})
export class OrdersPage implements IOrderView, IOrderController {
  private readonly vm = inject(OrderViewModel); // IOrderView

  // Delegate all view state to the ViewModel
  readonly orders    = this.vm.orders;
  readonly loading   = this.vm.loading;
  readonly saving    = this.vm.saving;
  readonly isEmpty   = this.vm.isEmpty;
  readonly canCreate = this.vm.canCreate;

  ngOnInit() { this.vm.load(); }

  // ── IOrderController ─────────────────────────────────────
  create(data: CreateOrder): void { this.vm.create(data); }
  remove(id: string): void { this.vm.remove(id); }
}
```

### 4. Write the template against IView + IController only

The template only uses names that exist in the two interfaces. Nothing else:

```html
<!-- orders.html -->
@if (loading()) {
  <app-spinner />
} @else if (isEmpty()) {
  <p>{{ i18n.t('orders.empty') }}</p>
} @else {
  @for (order of orders(); track order.id) {
    <app-order-card [order]="order" (remove)="remove(order.id)" />
  }
}
@if (canCreate()) {
  <button (click)="create(form.value)">{{ i18n.t('orders.create') }}</button>
}
```

---

## Rules

### Contracts always first
Write `*.contracts.ts` before any implementation. The interface is the design decision. Implementation is mechanical.

### IView is the only bridge
The ViewController must NOT inject the ModelView directly by class if you want full substitutability. Inject by class for pragmatism, but only call what IView declares.

### No logic in templates
Every UI conditional, filter, or presentation derivation is a `computed()` in the ModelView, declared in IView. Business decisions remain in the backend; the template only reads signals and calls controller methods.

```ts
// ✗ Wrong — logic in template
@if (orders().length > 0 && !loading() && user().role === 'admin')

// ✓ Correct — UI state plus a backend decision, exposed via IOrderView
readonly showList = computed(
  () => this.orders().length > 0 && !this.loading() && this.capabilities().canViewOrders
);
```

### ModelView is always scoped to the component
Use `providers: [XxxViewModel]` on the `@Component` decorator, not `providedIn: 'root'`. This ties the ViewModel's lifecycle to the component — no stale state across navigations.

### Model is always injected into the ModelView
The ModelView never instantiates services. It injects them. The ViewController never touches the Model.

---

## Framework Implementations

### React (hooks) — most natural fit

Hooks are scoped to the component instance automatically — no singleton concern:

```ts
// useOrderViewModel.ts — ModelView as a hook
function useOrderViewModel(): IOrderView & Pick<IOrderController, 'load'> {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(false);
  const isEmpty = orders.length === 0 && !loading;
  const canCreate = capabilities.canCreate; // backend-supplied decision

  const load = useCallback(async () => {
    setLoading(true);
    setOrders(await orderService.fetchOrders());
    setLoading(false);
  }, []);

  return { orders, loading, isEmpty, canCreate, load };
}

// OrdersPage.tsx — ViewController as a component
function OrdersPage() {
  const vm = useOrderViewModel();             // IOrderView
  const { create, remove } = useOrderController(vm); // IOrderController

  useEffect(() => { vm.load(); }, []);

  return <OrdersView {...vm} onCreate={create} onRemove={remove} />;
}
```

### SwiftUI — native fit

```swift
// OrderViewModel.swift — ModelView
@MainActor
class OrderViewModel: ObservableObject, IOrderView {
  @Published var orders: [Order] = []
  @Published var loading = false
  var isEmpty: Bool { orders.isEmpty && !loading }

  private let model: IOrderModel

  init(model: IOrderModel = OrderService()) { self.model = model }

  func load() async { ... }
}

// OrdersView.swift — ViewController
struct OrdersView: View, IOrderController {
  @StateObject private var vm = OrderViewModel()

  var body: some View {
    Group {
      if vm.loading { ProgressView() }
      else if vm.isEmpty { EmptyStateView(onCreate: create) }
      else { OrderListView(orders: vm.orders, onRemove: remove) }
    }
    .task { await vm.load() }
  }

  func create(_ data: CreateOrder) { ... }
  func remove(_ id: String) { ... }
}
```

### Jetpack Compose — native fit

```kotlin
// OrderViewModel.kt — ModelView
class OrderViewModel(private val model: IOrderModel) : ViewModel(), IOrderView {
  private val _orders = MutableStateFlow<List<Order>>(emptyList())
  override val orders: StateFlow<List<Order>> = _orders.asStateFlow()
  override val loading = MutableStateFlow(false)
  override val isEmpty = combine(orders, loading) { o, l -> o.isEmpty() && !l }
    .stateIn(viewModelScope, SharingStarted.Lazily, true)

  override fun load() { viewModelScope.launch { ... } }
}

// OrdersScreen.kt — ViewController
@Composable
fun OrdersScreen(vm: OrderViewModel = viewModel()) {
  val orders by vm.orders.collectAsState()
  val isEmpty by vm.isEmpty.collectAsState()

  if (isEmpty) EmptyState(onCreate = vm::create)
  else OrderList(orders = orders, onRemove = vm::remove)
}
```

---

## Naming Conventions

| Thing | Convention | Example |
|---|---|---|
| Model interface | `IXxxModel` | `IOrderModel` |
| View interface | `IXxxView` | `IOrderView` |
| Controller interface | `IXxxController` | `IOrderController` |
| Screen folder | one folder per screen, siblings inside (`orders/orders.page.ts`); flat layout fails the gate | `pages/orders/` |
| Contracts file | `xxx.contracts.ts` | `orders.contracts.ts` |
| ModelView | `XxxViewModel` | `OrderViewModel` |
| ViewController | `XxxPage` / `XxxScreen` | `OrdersPage` |
| Computed booleans | Descriptive names | `isEmpty`, `canCreate`, `showList` |

---

## What This Is Not

- **Not MVC** — no separate Controller class; actions live in the ViewController alongside view state.
- **Not classic MVVM** — adds an explicit `IView` port between the two classes, and splits ViewModel into ModelView (data side) and ViewController (UI side).
- **Not over-engineering** — the contracts file is 15–30 lines. The benefit is permanent clarity, testability without a DOM, and substitutable implementations.

---

## Connection to Hexagonal Architecture

Contract Flow uses existing **Ports & Adapters (Hexagonal)** dependency conventions
alongside MVVM UI/viewmodel organization. It does not extend or replace either
architecture. The implementation boundaries below support the delivery flow:

```
Template / Markup              ← outer shell
    ↕  IXxxView / IXxxController   ← UI port (Contract Flow)
ModelView + ViewController
    ↕  IXxxModel / IService        ← domain port
Service layer
    ↕  ICollection / IEmailSender  ← infrastructure port (classic hexagonal)
MongoDB / Dynamo / SendGrid    ← adapters
```

Hexagonal describes ports/adapters and dependency direction; MVVM describes
view/viewmodel organization. Contract Flow describes harness ownership, approval,
generation and evidence, while retaining the existing implementation checks.
