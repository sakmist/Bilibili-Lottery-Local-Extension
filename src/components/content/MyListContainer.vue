<script setup>


import MyList from '@/components/content/MyList.vue'
import { computed, inject, onBeforeUnmount, reactive, ref, watch } from "vue"
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome'
import { faClock, faCrown, faFilter, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import VueDatePicker from '@vuepic/vue-datepicker';
import { format_date_to_string, parse_date_string } from "@/utils/utils";

import { INJECTION_KEY } from '@/constants/injection-key';
import { REPEAT_COMMENT_FILTER_OPTIONS } from "@/constants/constants";

const show_error_modal = inject(INJECTION_KEY.SHOW_ERROR_MODAL)
const show_loading_modal = inject(INJECTION_KEY.SHOW_LOADING_MODAL)

const video_id = inject(INJECTION_KEY.VIDEO_ID)
const video_detail = inject(INJECTION_KEY.VIDEO_DETAIL)
const enable_comment_list = inject(INJECTION_KEY.ENABLE_COMMENT_LIST)
const enable_like_list = inject(INJECTION_KEY.ENABLE_LIKE_LIST)
const enable_forward_list = inject(INJECTION_KEY.ENABLE_FORWARD_LIST)

const show_list = inject(INJECTION_KEY.SHOW_LIST);
const comment_list = inject(INJECTION_KEY.COMMENT_LIST);
const like_list = inject(INJECTION_KEY.LIKE_LIST);
const forward_list = inject(INJECTION_KEY.FORWARD_LIST);
const user_list = inject(INJECTION_KEY.USER_LIST);
const video_url = inject(INJECTION_KEY.VIDEO_URL);


const login_user = inject(INJECTION_KEY.LOGIN_USER)

//最大页面上展示的列表数量
const MAX_DISPLAY_USER_LIST = 100

const ARRAY_LEVEL_OPTION = [
    '',
    1,
    2,
    3,
    4,
    5,
    6
]



/**
 * 过滤器
 */
const number_people_selected_filter = ref(1)
const repeat_comment_filter = ref(REPEAT_COMMENT_FILTER_OPTIONS.ONLY_FIRST_USER_COMMENT)
const min_level_filter = ref('')
const vip_filter = ref(false)
const content_filter = ref('')
const max_content_length_filter = ref(90000)
const date_comment_filter_start = ref(null)
const date_comment_filter_end = ref(null)
const only_fans = ref(false);

const list_offset = ref(0)
const selected_user_ids = reactive(new Set())

/**
 * 抽选结果控制器
 */

const result_status = ref(false)
const result_end_time = ref('')

//中奖者用户列表
const result_winner_list = reactive([])

const copy_formats = [
    { label: '名字 UID', format: user => `${user.user_name} ${user.id}`, separator: '\n' },
    { label: '@名字 UID', format: user => `@${user.user_name} ${user.id}`, separator: '\n' },
    { label: '@名字 …', format: user => `@${user.user_name}`, separator: ' ' },
]
const copy_status = ref('')
const copy_failed = ref(false)
let copy_status_timeout


const filtered_list = computed(() => {

    const id_set = new Set(); // 用于过滤重复用户ID
    const max_length = max_content_length_filter.value;

    //创建一个副本, 反转数组顺序, 过滤元素, 恢复数组顺序
    return user_list.slice().reverse().filter(user => {
        let result = true;

        // 只保留每个用户的首条评论（基于 user.id）
        if (repeat_comment_filter.value === REPEAT_COMMENT_FILTER_OPTIONS.ONLY_FIRST_USER_COMMENT) {
            if (id_set.has(user.id)) {
                result = false;
            } else {
                id_set.add(user.id);
            }
        }

        // 只有是评论列表的时候 才启用的过滤器
        if (enable_comment_list.value) {

            //过滤 非原创评论
            if (result && repeat_comment_filter.value === REPEAT_COMMENT_FILTER_OPTIONS.ONLY_ORIGINAL_COMMENT) {
                // 如果是原创评论，original_comment_id 应该为 0
                result = user.original_comment_id === 0;
            }

            // 用户等级过滤
            if (result && min_level_filter.value !== '') {
                result = user.level >= Number(min_level_filter.value); // 确保比较的是数字
            }

            // VIP过滤
            if (result && vip_filter.value === true) {
                result = user.vip && user.vip !== ''; // 确保 user.vip 存在且不为空
            }

            // 评论内容过滤 (包含关键词)
            if (result && content_filter.value !== '') {
                result = user.content.includes(content_filter.value);
            }

            if (result && Number.isInteger(max_length) && max_length >= 0) {
                result = [...user.content].length <= max_length;
            }

            // 最早评论时间过滤
            if (result && date_comment_filter_start.value) {
                result = parse_date_string(user.date) >= parse_date_string(date_comment_filter_start.value);
            }

            // 最晚评论时间过滤
            if (result && date_comment_filter_end.value) {
                result = parse_date_string(user.date) <= parse_date_string(date_comment_filter_end.value);
            }




        }
        return result;
    }).reverse();
});

// 辅助函数示例 (你需要根据你的日期格式实现)
// function parse_date_string(dateStr) {
//     // 例如: return new Date(dateStr).getTime();
//     // 或使用更健壮的日期解析库如 date-fns 或 moment.js
//     // 确保能处理你项目中的日期格式
//     return new Date(dateStr).getTime(); // 示例，返回时间戳以便比较
// }



//页面上显示用的数组
const display_filtered_list = computed(() => {

    //限制页面上显示的元素数量, 避免浏览器卡死
    return filtered_list.value.slice(list_offset.value, list_offset.value + MAX_DISPLAY_USER_LIST);

})

// //如果源列表发生变化 重置抽奖状态
// watch(props.user_list, () => {
//     reset_result_status()
// })

watch(filtered_list, (list) => {
    list_offset.value = 0;
    if (!selected_user_ids.size) return;

    const filtered_ids = new Set(list.map(user => user.id));
    for (const id of selected_user_ids) {
        if (!filtered_ids.has(id)) selected_user_ids.delete(id);
    }
});

function selectUser(id, checked) {
    if (checked) {
        selected_user_ids.add(id);
    } else {
        selected_user_ids.delete(id);
    }
}

function selectAllFiltered() {
    for (const user of filtered_list.value) {
        if (user.id != null) selected_user_ids.add(user.id);
    }
}

function clearCopyStatus() {
    clearTimeout(copy_status_timeout);
    copy_status.value = '';
}

watch(result_status, clearCopyStatus);
onBeforeUnmount(clearCopyStatus);

async function copyList({ format, separator }) {
    const copying_winners = result_status.value;
    const remaining_ids = new Set(selected_user_ids);
    const users = copying_winners
        ? result_winner_list
        : filtered_list.value.filter(user => remaining_ids.delete(user.id));
    if (!users.length) return;

    const text = users.map(format).join(separator);
    let failed = false;
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        failed = true;
    }
    if (result_status.value !== copying_winners) return;

    clearCopyStatus();
    copy_failed.value = failed;
    copy_status.value = failed ? '复制失败，请重试' : `已复制 ${users.length} 条${copying_winners ? '中奖' : '选中'}记录`;
    copy_status_timeout = setTimeout(clearCopyStatus, 2500);
}

/**
 * 随机选出胜利者
 */
function calculate_array_result_list() {

    // 检查 抽选人数 是否是大于 1 的整数
    if (!Number.isInteger(number_people_selected_filter.value) || number_people_selected_filter.value < 1) {
        show_error_modal(true, '抽选人数无效')
        return
    }
    // 检查 抽选人数 是否小于或等于数组的长度
    if (number_people_selected_filter.value > filtered_list.value.length) {
        show_error_modal(true, '抽选人数必须小于或等于参加人数')
        return
    }
    //显示加载框
    show_loading_modal(true, '抽选中')
    //记录抽出的index
    const index_list = new Set();

    do {
        //根据参加列表 生成一个随机index
        const random_index = Math.floor(Math.random() * filtered_list.value.length);

        //如果该元素还未被抽中
        if (!index_list.has(random_index)) {
            //记录index 避免重复抽中
            index_list.add(random_index);

            //保存抽中的用户ID
            // result_user_id_list.push(filtered_list.value[random_index].id);
            //保存抽中的用户对象
            result_winner_list.push(filtered_list.value[random_index]);
        }
    }
    //循环直到抽满所需人数
    // while (result_user_id_list.length < number_people_selected_filter.value)
    while (result_winner_list.length < number_people_selected_filter.value)
    //隐藏加载框
    show_loading_modal(false, '')

    //抽完后 激活抽选结果flag
    result_status.value = true
    //记录抽奖时间
    result_end_time.value = format_date_to_string(new Date())

    //避免DOM复用导致图片无法加载
    // user_list_key_local.value++

}


/**
 * 重置用户中奖状态
 */
function reset_result_status() {

    result_status.value = false;
    result_end_time.value = '';

    //清空抽中用户数组
    // result_user_id_list.length = 0;

    result_winner_list.length = 0;

}


function csv_escape(value) {
    if (value === undefined || value === null) {
        return '';
    }
    const string_value = String(value).replace(/"/g, '""');
    return /[",\n]/.test(string_value) ? `"${string_value}"` : string_value;
}

function downloadFilteredCommentData() {
    if (!enable_comment_list.value) {
        show_error_modal(true, '只有评论列表支持导出');
        return;
    }

    if (!filtered_list.value.length) {
        show_error_modal(true, '当前没有可导出的评论数据');
        return;
    }

    const comment_base_url = video_url?.value || '';

    const headers = ['名字', '评论', '评论时间', 'uid', '评论链接', '用户等级', '是否会员'];
    const rows = filtered_list.value.map(user => {
        const comment_link = user.reply_id ? `${comment_base_url}#reply${user.reply_id}` : comment_base_url;
        return [
            user.user_name || '',
            user.content || '',
            user.date || '',
            user.id ?? '',
            comment_link || '',
            user.level ?? '',
            user.vip ? '是' : '否',
        ];
    });

    const csv_content = [headers, ...rows].map(row => row.map(csv_escape).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv_content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `筛选评论_${format_date_to_string(new Date()).replace(/[: ]/g, '_')}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
}






// onMounted(() => {
//     // date_comment_filter_start.value = new Date();
//     // date_comment_filter_end.value = new Date();
// })




</script>

<template>
    <div>
        <div v-if="user_list.length > 0">

            <div class="row justify-content-center gy-2">
                <div class="col-12 ">
                    <div class="p-2 my-2 text-center">
                        <h3><font-awesome-icon :icon="faFilter" class=" me-1" /> 请选择想要开启的过滤器</h3>
                        <div v-show="!enable_comment_list" class="small">(更多的过滤器只有在抽取评论的时候才能用)</div>
                    </div>
                </div>

                <div class="col-3">
                    <div class="p-2 my-2 fs-5 text-center">
                        未过滤前的用户人数 <span class="fw-bold">{{ user_list.length }}</span>
                    </div>
                </div>
                <div class="col-3">
                    <div class="rounded p-2 my-2 fs-5 text-center">
                        过滤后的用户人数 <span class="fw-bold">{{ filtered_list.length }}</span>
                    </div>
                </div>

                <div class="col-12 col-xl-10">

                    <div class="input-group">
                        <div class="input-group-text">
                            要抽选的人数
                        </div>
                        <input v-model.number="number_people_selected_filter" class="form-control" type="number" min=1
                            :disabled="result_status" />

                        <div class="input-group-text">
                            <span>过滤重复用户</span>
                            <!-- <span v-if="enable_comment_list">同用户多次评论</span>
                        <span v-else>同用户多次转发/点赞</span> -->
                        </div>
                        <select class="form-select" v-model="repeat_comment_filter" :disabled="result_status">
                            <option :value="REPEAT_COMMENT_FILTER_OPTIONS.NONE">{{
                                REPEAT_COMMENT_FILTER_OPTIONS.get_description(REPEAT_COMMENT_FILTER_OPTIONS.NONE) }}
                            </option>
                            <option :value="REPEAT_COMMENT_FILTER_OPTIONS.ONLY_FIRST_USER_COMMENT">{{
                                REPEAT_COMMENT_FILTER_OPTIONS.get_description(REPEAT_COMMENT_FILTER_OPTIONS.ONLY_FIRST_USER_COMMENT)
                            }}
                            </option>

                            <!-- 原创评论选项只有在评论列表的时候才生效 -->
                            <option v-if="enable_comment_list"
                                :value="REPEAT_COMMENT_FILTER_OPTIONS.ONLY_ORIGINAL_COMMENT">{{
                                    REPEAT_COMMENT_FILTER_OPTIONS.get_description(REPEAT_COMMENT_FILTER_OPTIONS.ONLY_ORIGINAL_COMMENT)
                                }}
                            </option>

                        </select>

                        <template v-if="enable_comment_list">


                            <div class="input-group-text">
                                最低等级
                            </div>
                            <select class="form-select" v-model="min_level_filter" :disabled="result_status">
                                <option v-for="(value, index) of ARRAY_LEVEL_OPTION" :key="index" :value="value">{{
                                    value === '' ? '不限制' : value }}</option>
                            </select>
                            <div class="input-group-text">
                                VIP会员
                            </div>
                            <select class="form-select" v-model="vip_filter" :disabled="result_status">
                                <option :value="false">不限制</option>
                                <option :value="true">只保留VIP会员用户</option>
                            </select>
                        </template>
                    </div>


                </div>

                <div v-if="enable_comment_list" class="col-12 col-xl-10">
                    <div class="row g-2 align-items-center">
                        <div class="col-12 col-lg-4">
                            <div class="input-group">
                                <div class="input-group-text">
                                    评论内容包含
                                </div>
                                <input v-model.lazy="content_filter" class="form-control" type="text"
                                    placeholder="不限制" :disabled="result_status" />
                            </div>
                        </div>
                        <div class="col-12 col-lg-4">
                            <div class="input-group">
                                <div class="input-group-text">
                                    最早评论时间
                                </div>
                                <div class="flex-grow-1">
                                    <VueDatePicker v-model="date_comment_filter_start" auto-apply placeholder="不限制"
                                        locale="zh" format="yyyy-MM-dd HH:mm:ss" :disabled="result_status"
                                        class="w-100" />
                                </div>
                            </div>
                        </div>
                        <div class="col-12 col-lg-4">
                            <div class="input-group">
                                <div class="input-group-text">
                                    最晚评论时间
                                </div>
                                <div class="flex-grow-1">
                                    <VueDatePicker v-model="date_comment_filter_end" auto-apply placeholder="不限制"
                                        locale="zh" format="yyyy-MM-dd HH:mm:ss" :disabled="result_status"
                                        class="w-100" />
                                </div>
                            </div>
                        </div>
                        <div class="col-12 col-lg-4">
                            <div class="input-group">
                                <label for="max-comment-length" class="input-group-text">最大评论字数</label>
                                <input id="max-comment-length" v-model.number="max_content_length_filter"
                                    class="form-control" type="number" min="0" step="1"
                                    placeholder="不限制" :disabled="result_status" />
                            </div>
                        </div>
                        <div class="col-12 col-lg-4">
                            <button class="input-group-text" :disabled="!filtered_list.length"
                                @click="downloadFilteredCommentData">
                                导出筛选评论
                            </button>
                        </div>
                    </div>
                </div>

                <div class="col-12 col-xl-10 text-center">

                    <button v-show="!result_status" class="btn btn-miku btn-lg mt-2"
                        @click="calculate_array_result_list">开始抽选</button>
                    <button v-show="result_status" class="btn btn-secondary btn-lg mt-2"
                        @click="reset_result_status">重置列表&重新抽选</button>

                </div>



                <div v-show="result_status" class="col-12 col-xl-10 text-center">

                    <div class="bg-pink text-bg-success rounded p-2 my-2 fw-bold">
                        {{ result_end_time }} 抽选完成 结果如下
                    </div>

                </div>

                <div v-if="result_status || filtered_list.length" class="col-12 col-xl-10">
                    <div class="card p-3">
                        <div class="d-flex align-items-center flex-wrap gap-2">
                            <span v-if="result_status" class="fw-semibold">复制中奖名单</span>
                            <template v-else>
                                <span class="fw-semibold">已选中 {{ selected_user_ids.size }} 人</span>
                                <button type="button" class="btn btn-outline-secondary btn-sm"
                                    @click="selectAllFiltered">全选筛选结果</button>
                                <button type="button" class="btn btn-outline-secondary btn-sm"
                                    :disabled="!selected_user_ids.size" @click="selected_user_ids.clear()">取消全选</button>
                                <span>复制选中用户</span>
                            </template>
                            <button v-for="format in copy_formats" :key="format.label" type="button"
                                class="btn btn-outline-primary btn-sm"
                                :disabled="!result_status && !selected_user_ids.size" @click="copyList(format)">
                                {{ format.label }}
                            </button>
                        </div>
                        <div role="status" class="small" :class="copy_failed ? 'text-danger' : 'text-success'">
                            {{ copy_status }}
                        </div>
                    </div>
                </div>

            </div>

            <hr />

            <!-- 参加用户列表 -->
            <MyList v-show="!result_status" :list="display_filtered_list" :result_status="result_status"
                :offset="list_offset" :selected-user-ids="selected_user_ids" @select-user="selectUser" />

            <!-- 中奖用户列表 -->
            <MyList v-show="result_status" :list="result_winner_list" :result_status="result_status" />


            <!-- 分页切换 -->
            <div v-show="!result_status && filtered_list.length > MAX_DISPLAY_USER_LIST"
                class="my-2 row justify-content-center align-items-center">
                <div class="col-auto">
                    <button v-show="list_offset > 0" class="btn btn-outline-secondary px-4"
                        @click="list_offset -= MAX_DISPLAY_USER_LIST">上一页</button>
                </div>
                <div class="col-1">
                    <div class="bg-body-secondary rounded p-2 my-2 text-center"> {{ list_offset / MAX_DISPLAY_USER_LIST
                        + 1
                    }} / {{
                            Math.ceil(filtered_list.length / MAX_DISPLAY_USER_LIST) }} </div>
                </div>
                <div class="col-auto">
                    <button v-show="(list_offset + MAX_DISPLAY_USER_LIST) < filtered_list.length"
                        class="btn btn-outline-secondary px-4"
                        @click="list_offset += MAX_DISPLAY_USER_LIST">下一页</button>
                </div>
            </div>

            <!-- 如果列表超过显示上限-->
            <!-- <div v-show="!result_status && filtered_list.length > MAX_DISPLAY_USER_LIST" class=" my-2">
            <div class="bg-secondary text-bg-secondary rounded p-2 my-2 fw-bold text-center">
                列表长度已超过显示上限 {{ MAX_DISPLAY_USER_LIST }}， 为避免浏览器卡顿 后续数据不会直接在页面上显示，这不影响参加抽选
            </div>
        </div> -->

        </div>
        <div v-else>
            <h3 class="text-center my-4"><font-awesome-icon :icon="faTriangleExclamation" class=" me-1" /> 未提取到符合要求的用户
            </h3>
        </div>
    </div>

</template>

<style scoped></style>
