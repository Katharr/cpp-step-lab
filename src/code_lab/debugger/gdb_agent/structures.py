"""在 GDB Python 中把真实调试值转为有界序列；不解析 pretty-printer 文本。"""
import gdb


def record_fields(kind):
    if kind.code != gdb.TYPE_CODE_STRUCT:
        return []
    fields = kind.fields()
    if any(field.is_base_class for field in fields):
        return []
    fields = [field for field in fields if getattr(field, 'bitpos', None) is not None]
    scalar = (gdb.TYPE_CODE_INT, gdb.TYPE_CODE_FLT, gdb.TYPE_CODE_BOOL, gdb.TYPE_CODE_CHAR, gdb.TYPE_CODE_ENUM)
    if not 1 <= len(fields) <= 8 or any(not field.name or field.type.strip_typedefs().code not in scalar for field in fields):
        return []
    return [field.name for field in fields]


def element(value, index, coordinates, fields=()):
    item = {"index": index, "coordinates": coordinates, "state": "ok", "value": None, "note": None}
    try:
        item["storageAddress"] = str(int(value.address)) if value.address is not None else None
        if value.is_optimized_out or value.is_unavailable:
            raise gdb.error("调试值不可用或已被优化")
        item["value"] = value.format_string(raw=True, max_elements=8)
        if fields:
            item["fieldValues"] = [value[name].format_string(raw=True, max_elements=8) for name in fields]
    except (gdb.error, RuntimeError) as error:
        item.update(state="unavailable", note="读取失败：" + str(error))
    return item


def matrix_page(shape, budget):
    rows, columns = shape
    # 宽矩阵优先留出两行，让同一列的上下对应关系可见。
    width = min(columns, max(1, budget // 2))
    height = min(rows, max(1, budget // width))
    return {"rowOffset": 0, "columnOffset": 0,
            "rows": height, "columns": min(columns, budget // height)}


def describe(value, window):
    """按真实坐标读取有界窗口，元素保留行优先的线性下标。"""
    kind = value.type.strip_typedefs()
    if kind.code in (gdb.TYPE_CODE_REF, gdb.TYPE_CODE_RVALUE_REF):
        value = value.referenced_value()
        kind = value.type.strip_typedefs()
    name = str(kind)
    view = {"kind": None, "shape": [], "lowerBounds": [], "total": 0,
            "offset": 0, "limit": window.get("limit", 50), "elements": [],
            "hidden": 0, "state": "ok", "note": None}
    try:
        if kind.code == gdb.TYPE_CODE_ARRAY:
            dimensions, lower = [], []
            while kind.code == gdb.TYPE_CODE_ARRAY:
                start, end = kind.range()
                dimensions.append(int(end - start + 1))
                lower.append(int(start))
                kind = kind.target().strip_typedefs()
            view.update(kind="matrix" if len(dimensions) == 2 else "array",
                        shape=dimensions, lowerBounds=lower)
            if len(dimensions) > 2:
                raise gdb.error("暂不展开三维及以上数组")
            if len(dimensions) == 1 and (fields := record_fields(kind)):
                view["recordFields"] = fields
            total = dimensions[0] * (dimensions[1] if len(dimensions) == 2 else 1)

            def read(index):
                coords = ([index // dimensions[1] + lower[0], index % dimensions[1] + lower[1]]
                          if len(dimensions) == 2 else [index + lower[0]])
                current = value
                for coordinate in coords:
                    current = current[coordinate]
                return current, coords
        elif name.startswith(("std::vector<", "std::__debug::vector<")):
            view["kind"] = "vector"
            # libstdc++ 的调试字段，同其现成 printer 的长度/元素来源；不调用 inferior 方法。
            if str(kind.template_argument(0)).strip() == "bool":
                raise gdb.error("vector<bool> 为位压缩特化，暂不可靠展开")
            start = value["_M_impl"]["_M_start"]
            finish = value["_M_impl"]["_M_finish"]
            total = int(finish - start)
            view["shape"], view["lowerBounds"] = [total], [0]

            def read(index):
                return (start + index).dereference(), [index]
        elif ("basic_string<char," in name or name in ("std::string", "std::__cxx11::string")):
            view["kind"] = "string"
            printer = gdb.default_visualizer(value)
            if printer is not None:
                lazy = printer.to_string()
                if not isinstance(lazy, gdb.LazyString):
                    raise gdb.error("string 格式化器未返回可按长度读取的字符序列")
                total = int(lazy.length)
                start = gdb.Value(lazy.address).cast(lazy.type)
            else:
                # 本机 GCC 未安装 Python printers，复用 libstdc++ 可读的长度和数据指针。
                total = int(value["_M_string_length"])
                start = value["_M_dataplus"]["_M_p"]
            if total < 0:
                raise gdb.error("string 长度不可确认")
            view["shape"], view["lowerBounds"] = [total], [0]
            view["note"] = "按 char 字节显示；UTF-8 中文占多个格子，保留内嵌空字符"

            def read(index):
                return (start + index).dereference(), [index]
        else:
            return None
        if total < 0 or total > 2 ** 53 - 1:
            raise gdb.error("元素数量异常，未读取")
        view["total"] = total
        rectangle = window.get("matrixWindow")
        if total and view["kind"] == "matrix" and "offset" not in window:
            height, width = view["shape"]
            rectangle = rectangle or matrix_page(view["shape"], view["limit"])
            row = rectangle["rowOffset"]
            column = rectangle["columnOffset"]
            row_end = min(height, row + rectangle["rows"])
            column_end = min(width, column + rectangle["columns"])
            view.update(matrixWindow=rectangle, offset=row * width + column,
                        limit=rectangle["rows"] * rectangle["columns"])
            indices = (r * width + c for r in range(row, row_end) for c in range(column, column_end))
        else:
            offset = min(max(0, window.get("offset", 0)), max(0, total - 1))
            view["offset"] = offset
            indices = range(offset, min(total, offset + view["limit"]))
        if total:
            first, _ = read(0)
            view["storageBase"] = str(int(first.address)) if first.address is not None else None
            view["elementSize"] = int(first.type.sizeof)
        for index in indices:
            try:
                current, coords = read(index)
                item = element(current, index, coords, view.get("recordFields", ()))
            except (gdb.error, RuntimeError) as error:
                coords = ([index // view["shape"][1] + view["lowerBounds"][0],
                           index % view["shape"][1] + view["lowerBounds"][1]]
                          if view["kind"] == "matrix" else [index + view["lowerBounds"][0]])
                item = {"index": index, "coordinates": coords, "state": "unavailable",
                        "value": None, "note": "读取失败：" + str(error)}
            view["elements"].append(item)
        view["hidden"] = total - len(view["elements"])
    except (gdb.error, RuntimeError, ValueError, TypeError) as error:
        view.update(state="unavailable", note="无法可靠展开：" + str(error))
    return view
