// express module 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();

function checkLogin(req, res, next) {
    if (!req.session.userid) {
        return res.redirect('/users/login');
    }
    return next();
}

async function checkPostOwner(req, res, next) {
    let userid = req.session.userid;
    if (!userid) {
        return res.status(401).send('로그인이 필요합니다.');
    }

    let row;
    try {
        let dbConn = require('../db/dbConnect');
        let [rows] = await dbConn.query('select * from board where idx = ?', [req.params.idx]);
        if (rows.length == 0) {
            return res.status(404).send('글이 존재하지 않습니다.');
        }
        row = rows[0];
    } catch (err) {
        console.error(`${req.params.idx} 번호글 작성자 확인 오류:`, err);
        return res.status(400).send('글 작성자 확인 오류');
    }

    if (row.userid !== userid) {
        return res.status(403).send('작성자만 수정 또는 삭제할 수 있습니다.');
    }

    res.locals.post = row;
    return next();
}

router.use(checkLogin);

// 라우팅 설정
router.route('/write')
.get((req,res) => {
    res.render('write', {userid: req.session.userid});
})
.post(async(req,res)=>{
    const userid = req.session.userid;
    const {title,content} = req.body;
    if( !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');

    }
    // mysql 연결 불러오기
    let dbConn = require('../db/dbConnect');
    
    // 글 등록
    try {
        let sql = 'insert into board values(NULL, ?, ?, ?, 0, now(), ?)';
        let [results] = await dbConn.query(sql, [userid, title, content, '']);
        console.log('글쓰기 성공:', results);
        return res.redirect('/board/list');
    } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
    }
});

// 리스트 페이지
router.route('/list{/*page}') // 선택적 파라메터로 page 값 받기
.get(async(req,res)=>{
    let page = req.params.page || 0; // page가 없으면 0
    // db 연결
    let dbConn = require('../db/dbConnect');
    // 전체 글의 수 확인
    let totalCount = 0; // 전체 글 수
    let pageCount = 5; // 페이지당 글 수(숫자 수정 가능)
    let totalPage = 0; // 전체 페이지 수
    let offset = 0; // 페이지의 첫 글의 위치
    try{
        let sql = 'select count(*) as cnt from board'; // 전체 레코드 수 조회
        let [results] = await dbConn.query(sql);
        totalCount = results[0].cnt;
        totalPage = Math.ceil(totalCount/pageCount);
        if ( page < 0) page = 0;
        if ( page >= totalPage) page = totalPage-1;
        offset = page * pageCount;
    } catch (err) {
        console.error('전체 글 개수 조회 오류:', err);
        return res.status(400).send('게시판 목록 조회 오류');
    }
    // 해당 페이지의 글 목록 조회
    try{
        let sql = 'select idx, userid, title, reg_date, hit from board order by (userid = ?) desc, idx desc limit ?, ?';
        let [rows] = await dbConn.query(sql, [req.session.userid, offset, pageCount]);
        return res.render('list', {
            rows: rows,
            page: page,
            totalPage: totalPage,
            userid: req.session.userid
        });
    } catch (err){
        console.error(`${page} 페이지 글목록 조회 오류:`, err);
        return res.status(400).send('게시판 목록 조회 오류');
    }
});

// 글 보기
router.route('/view/:idx')
.get(async (req,res) =>{
    // 글번호 파라메터 받기
    let idx = req.params.idx;
    let page = Number(req.query.page);
    if (!Number.isInteger(page) || page < 0) page = 0;

    // db 연결
    let dbConn = require('../db/dbConnect');

    function nl2br(str){
        if( typeof str != 'string') return str;
        return str.replace(/\n/g, '<br>');
    }

    try{
        // 해당 글 불러오기
        let sql = `select * from board where idx = ${idx}`;
        let [rows] = await dbConn.query(sql);
        if( rows.length == 0 ) return res.status(400).send('글이 존재하지 않습니다.');
        if (req.session.userid !== rows[0].userid) {
            let updateSql = 'update board set hit = hit + 1 where idx = ?';
            let [result] = await dbConn.query(updateSql, [idx]);
            if (result.affectedRows == 0) {
                return res.status(404).send('글이 존재하지 않습니다.');
            }
            rows[0].hit = Number(rows[0].hit) + 1;
        }
        // 개행 처리
        rows[0].content = nl2br(rows[0].content);
        return res.render('view', {
            row: rows[0],
            page: page,
            isOwner: req.session.userid === rows[0].userid
        });
    } catch(err) {
        console.error(`${idx} 번호글 조회/조회수 업데이트 오류:`, err);
        res.status(400).send('글 조회 오류');
    }
});

// 글 수정
router.route('/edit/:idx')
.get(checkPostOwner, async (req,res)=>{
    let idx = req.params.idx;
    return res.render('edit', {row: res.locals.post});
})
.post(checkPostOwner, async (req,res)=>{
    let idx = req.params.idx;
    // post data 가져오기
    let { title, content } = req.body;
    if( !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }
    // db 연결
    let dbConn = require('../db/dbConnect');

    try{
        // 글 수정 쿼리
        let sql = 'update board set title = ?, content = ? where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [title, content, idx, req.session.userid]);
        if (results.affectedRows == 0) {
            return res.status(404).send('수정할 글이 존재하지 않습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('update 쿼리 오류:', err);
        return res.render('edit_res', {error: true});
    }
});

// 글 삭제
router.route('/del/:idx')
.get(checkPostOwner, (req,res)=>{
    return res.render('del', {idx: req.params.idx});
})
.post(checkPostOwner, async (req,res)=> {
    let idx = req.params.idx;
    // db 연결
    let dbConn = require('../db/dbConnect');
    try{
        let sql = 'delete from board where idx = ? and userid = ?';
        let [results] = await dbConn.query(sql, [idx, req.session.userid]);
        if (results.affectedRows == 0) {
            return res.status(404).send('삭제할 글이 존재하지 않습니다.');
        }
        return res.redirect('/board/list');
    } catch(err) {
        console.error('delete 쿼리 오류:', err);
        return res.render('del_res', {error: true});
    }
});

// 모듈 내보내기
module.exports = router;