"""从已观察到的单步和执行前数据提取格子读写，不向 GDB 求值用户表达式。"""
import re


def empty_access():
    return {"line": None, "reads": [], "writes": []}


def collect_access(facts, previous, frames, motion, status, statement=None):
    result = empty_access()
    if not previous or previous["status"] != "paused" or status != "paused" or motion not in ("next", "step"):
        return result
    old = previous["frames"][0]
    if not frames or not old["line"] or not frames[0]["line"]:
        return result
    entered_call = frames[0]["id"] != old["id"]
    if entered_call:
        if motion != "step" or not any(frame["id"] == old["id"] for frame in frames[1:]):
            return result
    elif statement is None and frames[0]["line"] == old["line"]:
        return result
    line = old["line"]
    lookup = {}
    for item in sorted(previous["variables"], key=lambda item: (item.get("frame") is None, item.get("depth", 0))):
        if item.get("visible") and not item.get("shadowed"):
            lookup.setdefault(item["name"], item)
    # 控制语句只分析条件，不能递归把尚未执行的分支/循环体算作本步访问。
    explicit = statement is not None
    conditions = []
    for node in _walk(facts.tree.root_node):
        if node.type not in ("if_statement", "while_statement"):
            continue
        condition = node.child_by_field_name("condition")
        if condition is not None and node.start_point.row + 1 <= line <= condition.end_point.row + 1:
            conditions.append(condition)
    statements = [node for node in _walk(facts.tree.root_node)
                  if node.type in ("expression_statement", "declaration")
                  and node.start_point.row + 1 <= line <= node.end_point.row + 1]
    if explicit:
        pass
    elif conditions:
        if len(conditions) != 1:
            return result
        statement = conditions[0]
        # C++ 条件声明与初始化另有生命周期规则，此处只处理普通条件表达式。
        if statement.type == "condition_clause" and (
                statement.named_child_count != 1 or statement.child_by_field_name("value") is None
                or statement.named_children[0].type == "declaration"):
            return result
    elif len(statements) == 1:
        statement = statements[0]
    else:
        return result
    if statement.has_error:
        return result
    output_call, stream_output = _standard_output(facts, statement, lookup)
    if not explicit and not entered_call and statement.start_point.row != statement.end_point.row:
        # 仅在离开完整语句后标记；不依赖输出刷新，也不把中途暂停当作完成。
        if statement.start_point.row + 1 <= frames[0]["line"] <= statement.end_point.row + 1:
            return result
    if not explicit and statement.type == "declaration" and len(statement.children_by_field_name("declarator")) != 1:
        return result
    ancestor = statement.parent
    while ancestor:
        if not explicit and ancestor.type in ("if_statement", "while_statement", "for_statement", "do_statement", "switch_statement") and ancestor.start_point.row + 1 == line and not conditions:
            return result
        ancestor = ancestor.parent
    # 分别识别表达式中的确定读写与函数实参使用，不再因某个调用屏蔽整句。
    nodes = list(_walk(statement))
    assignments = [node for node in nodes if node.type == "assignment_expression"]
    updates = [node for node in nodes if node.type == "update_expression"]
    if conditions and (assignments or updates):
        return result
    if (output_call is not None or (stream_output and statement.start_point.row != statement.end_point.row)) and (assignments or updates):
        return result
    if len(assignments) + len(updates) > 1:
        return result
    if updates and not explicit and (statement.named_child_count != 1 or statement.named_children[0].id != updates[0].id):
        return result
    calls = [node for node in nodes if node.type == "call_expression"]
    addressed = set()
    if calls:
        for part in _walk(facts.tree.root_node):
            if part.type == "pointer_expression" and facts.text(part.child_by_field_name("operator")) == "&":
                addressed.update(facts.text(child) for child in _walk(part) if child.type == "identifier")
            elif part.type == "init_declarator" and any(child.type == "reference_declarator" for child in _walk(part)):
                value = part.child_by_field_name("value")
                if value is not None:
                    addressed.update(facts.text(child) for child in _walk(value) if child.type == "identifier")
    access_root = statement
    if entered_call:
        function = re.sub(r"\(.*|<.*", "", frames[0].get("function", "")).split("::")[-1]
        matching = [node for node in calls if re.sub(r"<.*", "", facts.text(node.child_by_field_name("function"))).split("::")[-1] == function]
        if len(matching) != 1:
            return result
        # 进入函数只证明该次实参求值已完成，外层赋值尚未执行。
        access_root = matching[0]

    def integer(node):
        if node is None:
            raise ValueError()
        text = facts.text(node)
        if node.type == "number_literal":
            if not re.fullmatch(r"(?:0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)(?:[uUlL]*)", text):
                raise ValueError()
            value = re.sub(r"[uUlL]+$", "", text)
            return int(value, 8 if len(value) > 1 and value[0] == "0" and value[1].isdigit() else 0 if value.startswith(("0x", "0X", "0b", "0B")) else 10)
        if node.type == "identifier":
            item = lookup.get(text, {})
            if item.get("state") == "ok" and re.fullmatch(r"-?\d+", item.get("value") or ""):
                return int(item["value"])
            raise ValueError()
        if node.type in ("parenthesized_expression", "subscript_argument_list") and node.named_child_count == 1:
            return integer(node.named_children[0])
        if node.type == "unary_expression":
            value = integer(node.child_by_field_name("argument"))
            operator = facts.text(node.child_by_field_name("operator"))
            if operator in ("+", "-", "~", "!"):
                return {"+": lambda: value, "-": lambda: -value, "~": lambda: ~value, "!": lambda: int(not value)}[operator]()
        if node.type == "binary_expression":
            left, right = integer(node.child_by_field_name("left")), integer(node.child_by_field_name("right"))
            operator = facts.text(node.child_by_field_name("operator"))
            if max(abs(left), abs(right)) > 2 ** 53:
                raise ValueError()
            if operator in ("/", "%") and right:
                quotient = (abs(left) // abs(right)) * (-1 if (left < 0) != (right < 0) else 1)
                return quotient if operator == "/" else left - quotient * right
            operations = {"+": lambda: left + right, "-": lambda: left - right, "*": lambda: left * right,
                          "&": lambda: left & right, "|": lambda: left | right, "^": lambda: left ^ right}
            if operator in operations:
                return operations[operator]()
        raise ValueError()

    target = assignments[0].child_by_field_name("left") if assignments else updates[0].child_by_field_name("argument") if updates else None
    if target is not None and any(node.type == "conditional_expression" for node in _walk(target)):
        # 条件表达式作为左值时，分支是写入目标，不能套用取值分支的读取规则。
        return result

    def cell_access(node, mode):
        if node.type != "subscript_expression" or (node.parent and node.parent.type == "subscript_expression"):
            return []
        base, coordinates = node, []
        try:
            while base.type == "subscript_expression":
                indices = base.child_by_field_name("indices")
                # 非祖先调用可能修改全局下标；不能沿用调用前的坐标猜测。
                dependencies = {facts.text(part) for part in _walk(indices) if part.type == "identifier"}
                for call in calls:
                    if call.start_byte <= node.start_byte < node.end_byte <= call.end_byte:
                        continue  # 祖先调用的函数体在实参求值之后才执行。
                    arguments = call.child_by_field_name("arguments")
                    exposed = {facts.text(child) for child in arguments.named_children if child.type == "identifier"}
                    if any(lookup.get(name, {}).get("frame", 0) is None or name in addressed or name in exposed for name in dependencies):
                        return []
                coordinates.insert(0, integer(base.child_by_field_name("indices")))
                base = base.child_by_field_name("argument")
            if base.type != "identifier":
                return []
            item = lookup.get(facts.text(base), {})
            data = item.get("data") or {}
            if item.get("state") != "ok" or data.get("state") != "ok" or len(coordinates) != len(data.get("shape", [])):
                return []
            if any(not lower <= coordinate < lower + size for coordinate, lower, size in zip(coordinates, data["lowerBounds"], data["shape"])):
                return []
            if "rowLengths" in data and coordinates[1] >= (data["rowLengths"][coordinates[0]] or 0):
                return []
            entries = []
            entry = (item["id"], tuple(coordinates))
            writing = not entered_call and target is not None and node.id == target.id
            if writing:
                entries.append(("writes", *entry))
            if not writing or updates or facts.text(assignments[0].child_by_field_name("operator")) != "=":
                entries.append((mode, *entry))
            return entries
        except (ValueError, TypeError, AttributeError, OverflowError):
            return []

    def certain_access(node, mode="reads"):
        if node is None:
            return []
        if node.type in ("lambda_expression", "sizeof_expression", "decltype", "noexcept_expression", "typeid_expression"):
            return []
        if node.type == "call_expression":
            # 裸元素作实参可能按值或按引用传递。统一记录使用，不冒充已确认读取；
            # 实参内部的算术运算则仍按真正取值处理，嵌套调用递归分析。
            arguments = node.child_by_field_name("arguments")
            return certain_access(arguments, "reads" if node.id == output_call else "uses")
        if node.type == "conditional_expression":
            # 条件一定求值；分支只保留两边都会访问的同一格子。
            # 不求值条件、不执行表达式，窗口外或未知值也不会影响判断。
            condition = certain_access(node.child_by_field_name("condition"))
            consequence = certain_access(node.child_by_field_name("consequence"), mode)
            alternative = set(certain_access(node.child_by_field_name("alternative"), mode))
            return condition + [entry for entry in consequence if entry in alternative]
        if node.type == "binary_expression":
            operator = facts.text(node.child_by_field_name("operator"))
            if operator == ">>":
                return []  # 输入流写入需另有成功证明。
            if operator in ("&&", "||"):
                return certain_access(node.child_by_field_name("left"))
            mode = "reads"
        if node.type == "pointer_expression":
            operator = node.child_by_field_name("operator")
            return certain_access(node.child_by_field_name("argument"), "uses") if operator and facts.text(operator) == "&" else []
        if node.type in ("unary_expression", "subscript_argument_list", "cast_expression"):
            mode = "reads"
        if node.type == "subscript_expression":
            return cell_access(node, mode) + [entry for child in node.named_children for entry in certain_access(child)]
        return [entry for child in node.named_children for entry in certain_access(child, mode)]

    entries = dict.fromkeys(certain_access(access_root))
    for kind, identity, coordinates in entries:
        if kind == "uses" and (("reads", identity, coordinates) in entries or ("writes", identity, coordinates) in entries):
            continue
        result.setdefault(kind, []).append({"variableId": identity, "coordinates": list(coordinates)})
    if any(result.get(kind) for kind in ("reads", "writes", "uses")):
        result["line"] = line
    return result


def _walk(node):
    yield node
    for child in node.named_children:
        yield from _walk(child)


def _standard_output(facts, statement, lookup):
    if statement.type != "expression_statement" or statement.named_child_count != 1:
        return None, False
    expression = statement.named_children[0]
    stream = expression
    while stream.type == "binary_expression" and facts.text(stream.child_by_field_name("operator")) == "<<":
        stream = stream.child_by_field_name("left")
    name = re.sub(r"\s+", "", facts.text(stream))
    if name in ("cout", "std::cout", "::std::cout") and not (name == "cout" and name in lookup):
        return None, True
    if expression.type != "call_expression":
        return None, False
    function = expression.child_by_field_name("function")
    arguments = expression.child_by_field_name("arguments")
    name = re.sub(r"\s+", "", facts.text(function)) if function else ""
    if name not in ("printf", "::printf", "std::printf", "::std::printf") or not arguments or not arguments.named_children:
        return None, False
    # 不把同名函数、函数指针或动态格式字符串当作标准输出。
    if name in ("printf", "::printf") and ("printf" in lookup or any(
            node.type == "function_declarator" and node.child_by_field_name("declarator") is not None
            and facts.text(node.child_by_field_name("declarator")) == "printf"
            for node in _walk(facts.tree.root_node))):
        return None, False
    format_node = arguments.named_children[0]
    if format_node.type != "string_literal":
        return None, False
    format_text = facts.text(format_node)
    if "\\" in format_text.replace("\\n", "").replace("\\t", "").replace("\\r", ""):
        return None, False
    # 仅接受普通取值格式；%n、位置参数和无法确认的扩展格式不推测。
    if "%" in re.sub(r"%%|%[-+ #0']*(?:\d+|\*)?(?:\.(?:\d+|\*))?(?:hh|ll|[hljztL])?[diuoxXfFeEgGaAcsp]", "", format_text):
        return None, False
    return expression.id, False
